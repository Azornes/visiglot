import React, { Suspense, useCallback, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  FolderOpen,
  KeyRound,
  Loader2,
  Package,
  Puzzle,
  RefreshCw,
  ScrollText,
  ShoppingBag,
  Star,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  AppSettings,
  ModelDownloadProgress,
  ModelStatus,
  PluginConfigField,
  PluginTestResult,
  PluginUpdateInfo,
} from '../../../types';
import type { PluginSubTabId, SettingsTabId } from '../../../utils/tabHistory';
import { api } from '../../../api/tauri';
import { useTranslation } from '../../../i18n';
import { lazyWithRetry, soundEffects, useClipboard } from '../../../shared-ui';
import { EngineIcon } from '../../common/EngineIcons';
import { PluginConfigRenderer } from '../../common/PluginConfigRenderer';
import {
  getPluginDescriptor,
  normalizePluginId,
  resetPluginConfig,
  resolvePluginModelId,
  setPluginFieldValue,
} from '../../../utils/pluginSchemas';
import { getMethodBadgeClass, type UnifiedPluginItem } from '../settingsPluginMetadata';
import { PluginHeaderDropzone } from '../PluginDropzoneCard';
import { PluginInteractiveTestSection } from '../PluginInteractiveTestSection';
import { PluginCatalogFilterBar } from '../PluginCatalogFilterBar';
import {
  computeFormatCounts,
  computeMethodCounts,
  isAnyCatalogFilterActive,
  matchesPluginSearchFields,
  resolveEffectiveFormatFilter,
  resolveEffectiveMethodFilter,
  type PluginCatalogFormatFilter,
  type PluginCatalogMethodFilter,
} from '../pluginCatalogFilters';

const loadMarketplaceView = () =>
  import('../MarketplaceView').then((m) => ({ default: m.MarketplaceView }));
let isMarketplacePrefetched = false;
function prefetchMarketplaceView() {
  if (isMarketplacePrefetched) return;
  isMarketplacePrefetched = true;
  void loadMarketplaceView().catch(() => {
    isMarketplacePrefetched = false;
  });
}
const MarketplaceView = lazyWithRetry(loadMarketplaceView, {
  label: 'MarketplaceView',
  reloadPath: '/src/components/settings/MarketplaceView.tsx',
});

export interface PluginReadinessInfo {
  status: 'ready' | 'needs_config' | 'needs_model' | 'disabled';
  label: string;
  badgeClass: string;
  dotColor: string;
  hint?: string;
}

export interface PluginsSettingsTabProps {
  formData: AppSettings;
  onUpdateSettingsImmediate: (updated: AppSettings) => void;
  onUpdateSettingsPersist: (updated: AppSettings) => void;
  pluginSubTab: PluginSubTabId;
  allPluginItems: UnifiedPluginItem[];
  activePluginDetail: UnifiedPluginItem | null;
  pluginUpdates: PluginUpdateInfo[];
  isCheckingUpdates: boolean;
  updatingPluginId: string | null;
  testingPluginId: string | null;
  pluginTestResults: Record<string, PluginTestResult>;
  onClearPluginTestResult: (pluginId: string) => void;
  isTestingAll: boolean;
  isReloadingNative: boolean;
  isReloadingPlugins: boolean;
  isReloadingOcr: boolean;
  alertMessage: string | null;
  modelStatuses: Record<string, ModelStatus | null>;
  modelDownloading: Record<string, boolean>;
  modelProgresses: Record<string, ModelDownloadProgress | null>;
  modelDownloadFeedback: Record<
    string,
    { type: 'success' | 'error'; title: string; message: string } | null
  >;
  getPluginReadiness: (
    pluginId: string,
    category: 'ocr' | 'translator' | 'speech' | 'tts',
    enabled: boolean,
    configSchema?: PluginConfigField[]
  ) => PluginReadinessInfo;
  getMethodIcon: (type: string) => React.ReactNode;
  onNavigateSettingsView: (next: {
    settingsTab?: SettingsTabId;
    pluginSubTab?: PluginSubTabId;
    selectedPluginKey?: string | null;
    selectedPluginName?: string | null;
  }) => void;
  onReloadNativePlugins: () => void;
  onReloadPlugins: () => void;
  onReloadOcr: () => void;
  onCheckPluginUpdates: () => void;
  onUpdateSinglePlugin: (manifestUri: string, id: string) => void;
  onTestPluginHealth: (plugin: { id: string; category: 'ocr' | 'translator' | 'speech' | 'tts' }) => void;
  onTestAllPlugins: () => void;
  onExportBundle: (pluginId: string, category?: string) => void;
  onDownloadModel: (engine: string, modelId: string) => void;
  onOpenPluginLogs: (pluginId: string) => void;
  onOpenScaffoldModal: () => void;
}

type PluginCategoryFilter = 'all' | 'ocr' | 'translator' | 'speech' | 'tts';

export const PluginsSettingsTab: React.FC<PluginsSettingsTabProps> = ({
  formData,
  onUpdateSettingsImmediate,
  onUpdateSettingsPersist,
  pluginSubTab,
  allPluginItems,
  activePluginDetail,
  pluginUpdates,
  isCheckingUpdates,
  updatingPluginId,
  testingPluginId,
  pluginTestResults,
  onClearPluginTestResult,
  isTestingAll,
  isReloadingNative,
  isReloadingPlugins,
  isReloadingOcr,
  alertMessage,
  modelStatuses,
  modelDownloading,
  modelProgresses,
  modelDownloadFeedback,
  getPluginReadiness,
  getMethodIcon,
  onNavigateSettingsView,
  onReloadNativePlugins,
  onReloadPlugins,
  onReloadOcr,
  onCheckPluginUpdates,
  onUpdateSinglePlugin,
  onTestPluginHealth,
  onTestAllPlugins,
  onExportBundle,
  onDownloadModel,
  onOpenPluginLogs,
  onOpenScaffoldModal,
}) => {
  const { t } = useTranslation();

  const [pluginCategoryFilter, setPluginCategoryFilter] = useState<PluginCategoryFilter>('all');
  const [pluginFormatFilter, setPluginFormatFilter] = useState<PluginCatalogFormatFilter>('all');
  const [pluginMethodFilter, setPluginMethodFilter] = useState<PluginCatalogMethodFilter>('all');
  const [onlyEnabledPlugins, setOnlyEnabledPlugins] = useState(false);
  const [pluginSearchQuery, setPluginSearchQuery] = useState('');
  const { copy: copyPluginId, isCopied: isPluginIdCopied } = useClipboard({ timeout: 2000 });

  const pluginCounts = useMemo(() => {
    const total = allPluginItems.length;
    const ocr = allPluginItems.filter((p) => p.category === 'ocr').length;
    const translator = allPluginItems.filter((p) => p.category === 'translator').length;
    const speech = allPluginItems.filter((p) => p.category === 'speech').length;
    const tts = allPluginItems.filter((p) => p.category === 'tts').length;
    return { total, ocr, translator, speech, tts };
  }, [allPluginItems]);

  const categoryFilteredItems = useMemo(() => {
    return allPluginItems.filter((item) => {
      if (pluginCategoryFilter === 'ocr' && item.category !== 'ocr') return false;
      if (pluginCategoryFilter === 'translator' && item.category !== 'translator') return false;
      if (pluginCategoryFilter === 'speech' && item.category !== 'speech') return false;
      if (pluginCategoryFilter === 'tts' && item.category !== 'tts') return false;
      return true;
    });
  }, [allPluginItems, pluginCategoryFilter]);

  const methodCounts = useMemo(
    () =>
      computeMethodCounts(categoryFilteredItems, (p) =>
        p.isLocal ? 'local' : p.isCloudApi ? 'api' : p.isScraper ? 'scraper' : 'llm'
      ),
    [categoryFilteredItems]
  );

  const formatCounts = useMemo(
    () => computeFormatCounts(categoryFilteredItems, (p) => p.type),
    [categoryFilteredItems]
  );

  const enabledPluginCount = useMemo(() => {
    return categoryFilteredItems.filter((p) => p.enabled).length;
  }, [categoryFilteredItems]);

  const effectiveMethodFilter = resolveEffectiveMethodFilter(pluginMethodFilter, methodCounts);
  const effectiveFormatFilter = resolveEffectiveFormatFilter(pluginFormatFilter, formatCounts);

  const filteredPluginItems = useMemo(() => {
    return categoryFilteredItems.filter((item) => {
      if (effectiveFormatFilter !== 'all' && item.type !== effectiveFormatFilter) return false;

      if (effectiveMethodFilter === 'local' && !item.isLocal) return false;
      if (effectiveMethodFilter === 'api' && !item.isCloudApi) return false;
      if (effectiveMethodFilter === 'scraper' && !item.isScraper) return false;
      if (effectiveMethodFilter === 'llm' && !item.isAi) return false;

      if (onlyEnabledPlugins && !item.enabled) return false;

      return matchesPluginSearchFields(pluginSearchQuery, [
        item.name,
        item.description,
        item.id,
        item.originBadge,
        item.categoryBadge,
        ...(item.badges?.flatMap((b) => [b.text, b.title]) ?? []),
        item.methodBadge.label,
        item.methodBadge.tooltip,
        item.methodBadge.type,
      ]);
    });
  }, [categoryFilteredItems, effectiveFormatFilter, effectiveMethodFilter, onlyEnabledPlugins, pluginSearchQuery]);

  const isAnyPluginFilterActive = useMemo(
    () =>
      isAnyCatalogFilterActive({
        categoryFilter: pluginCategoryFilter,
        methodFilter: effectiveMethodFilter,
        formatFilter: effectiveFormatFilter,
        statusToggleActive: onlyEnabledPlugins,
        searchQuery: pluginSearchQuery,
      }),
    [pluginCategoryFilter, effectiveMethodFilter, effectiveFormatFilter, onlyEnabledPlugins, pluginSearchQuery]
  );

  const handleClearPluginFilters = useCallback(() => {
    setPluginCategoryFilter('all');
    setPluginMethodFilter('all');
    setPluginFormatFilter('all');
    setOnlyEnabledPlugins(false);
    setPluginSearchQuery('');
  }, []);

  const detailConfigMeta = useMemo(() => {
    if (!activePluginDetail) return null;
    const isDynamicDetail = activePluginDetail.type === 'dynamic';
    const configTargetId = isDynamicDetail
      ? `dynamic:${activePluginDetail.id}`
      : activePluginDetail.id;
    const cleanDetailId = normalizePluginId(
      configTargetId,
      activePluginDetail.category === 'translator' ? 'translator' : undefined
    );
    const desc = getPluginDescriptor(cleanDetailId, activePluginDetail.configSchema);
    const req = desc.capabilities?.modelRequirement;
    const resolvedModelId = resolvePluginModelId(cleanDetailId, desc, formData);
    const statusKey = req ? `${req.engine}:${resolvedModelId}` : '';
    const readiness = getPluginReadiness(
      activePluginDetail.id,
      activePluginDetail.category,
      activePluginDetail.enabled,
      activePluginDetail.configSchema
    );
    return {
      configTargetId,
      cleanDetailId,
      desc,
      req,
      resolvedModelId,
      statusKey,
      readiness,
    };
  }, [activePluginDetail, formData, getPluginReadiness]);

  return (
    <div className="space-y-6">
      {/* Segmented Pill Bar: Installed / Marketplace */}
      <div className="flex items-center justify-center pt-1 pb-1">
        <div className="inline-flex items-center p-1 rounded-full bg-[var(--control-bg)] border border-[var(--border)] shadow-xs">
          <button
            type="button"
            onClick={() => {
              onNavigateSettingsView({
                settingsTab: 'plugins',
                pluginSubTab: 'installed',
                selectedPluginKey: null,
                selectedPluginName: null,
              });
            }}
            className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
              pluginSubTab === 'installed'
                ? 'bg-[var(--panel-hover)] text-[var(--fg-heading)] shadow-sm'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
            }`}
          >
            <Package size={14} className={pluginSubTab === 'installed' ? 'text-[var(--accent)]' : ''} />
            <span>{t('plugin.tabInstalled')}</span>
            {pluginUpdates.length > 0 && (
              <span
                className="inline-flex items-center justify-center font-black text-amber-500 text-sm ml-0.5 leading-none"
                title={t('plugin.updatesAvailable', { count: pluginUpdates.length })}
              >
                !
              </span>
            )}
          </button>

          <button
            type="button"
            onMouseEnter={prefetchMarketplaceView}
            onFocus={prefetchMarketplaceView}
            onClick={() => {
              onNavigateSettingsView({
                settingsTab: 'plugins',
                pluginSubTab: 'marketplace',
                selectedPluginKey: null,
                selectedPluginName: null,
              });
            }}
            className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
              pluginSubTab === 'marketplace'
                ? 'bg-[var(--panel-hover)] text-[var(--fg-heading)] shadow-sm'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
            }`}
          >
            <ShoppingBag size={14} className={pluginSubTab === 'marketplace' ? 'text-[var(--accent)]' : ''} />
            <span>{t('plugin.tabMarketplace')}</span>
          </button>
        </div>
      </div>

      {pluginSubTab === 'marketplace' ? (
        <Suspense fallback={null}>
          <MarketplaceView
            onPluginInstalledOrUpdated={() => {
              onReloadNativePlugins();
              onReloadPlugins();
              onReloadOcr();
            }}
          />
        </Suspense>
      ) : activePluginDetail ? (
        <div className="space-y-6">
          {/* Breadcrumbs Navigation */}
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() =>
                onNavigateSettingsView({
                  settingsTab: 'plugins',
                  pluginSubTab: 'installed',
                  selectedPluginKey: null,
                  selectedPluginName: null,
                })
              }
              className="text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors cursor-pointer flex items-center gap-1.5 font-medium"
            >
              <ArrowLeft size={13} />
              <span>{t('plugin.backToPluginSettings')}</span>
            </button>
            <ChevronRight size={13} className="text-[var(--fg-dim)]/50 shrink-0" />
            <span className="font-semibold text-[var(--fg-heading)]">{activePluginDetail.name}</span>
          </div>

          {/* Top Header Card */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border)] shadow-xs space-y-4">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="flex items-start sm:items-center gap-4 min-w-0 flex-1">
                <div className="w-14 h-14 rounded-2xl bg-[var(--topbar-bg)] border border-[var(--border)] flex items-center justify-center shrink-0 shadow-xs">
                  <EngineIcon
                    id={activePluginDetail.id}
                    name={activePluginDetail.name}
                    category={activePluginDetail.category}
                    size={32}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-xl sm:text-2xl font-bold text-[var(--fg-heading)] tracking-tight whitespace-nowrap">
                      {activePluginDetail.name}
                    </h2>
                    {(() => {
                      const readiness = getPluginReadiness(
                        activePluginDetail.id,
                        activePluginDetail.category,
                        activePluginDetail.enabled,
                        activePluginDetail.configSchema
                      );
                      return (
                        <span
                          className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1.5 shadow-2xs whitespace-nowrap shrink-0 ${readiness.badgeClass}`}
                          title={readiness.hint || readiness.label}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${readiness.dotColor}`} />
                          <span>{readiness.label}</span>
                        </span>
                      );
                    })()}
                    {activePluginDetail.isActiveMain ? (
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center gap-1 shadow-2xs whitespace-nowrap shrink-0">
                        <Check size={11} /> {t('plugin.isActive')} ({activePluginDetail.categoryBadge})
                      </span>
                    ) : activePluginDetail.enabled && activePluginDetail.onSelectMain ? (
                      <button
                        type="button"
                        onClick={() => {
                          activePluginDetail.onSelectMain?.();
                          soundEffects.playSuccessChime();
                        }}
                        className="text-[11px] font-semibold px-3 py-1 rounded-full bg-[var(--accent)] text-white hover:opacity-90 flex items-center gap-1.5 shadow-xs cursor-pointer transition-transform active:scale-95 whitespace-nowrap shrink-0"
                        title={`${t('plugin.setAsActive')} (${activePluginDetail.categoryBadge})`}
                      >
                        <Star size={11} className="fill-current text-amber-300" />
                        <span>{t('plugin.setAsActive')}</span>
                      </button>
                    ) : null}
                  </div>
                  <div className="text-xs text-[var(--fg-dim)] mt-1.5 flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-[var(--fg)] font-medium">{activePluginDetail.id}</span>
                    <span className="w-px h-3 bg-[var(--border)] shrink-0" aria-hidden="true" />
                    <span className="font-mono">{activePluginDetail.originBadge}</span>
                    <span className="w-px h-3 bg-[var(--border)] shrink-0" aria-hidden="true" />
                    <span>{activePluginDetail.categoryBadge}</span>
                    <span className="w-px h-3 bg-[var(--border)] shrink-0" aria-hidden="true" />
                    {activePluginDetail.badges && activePluginDetail.badges.length > 0 ? (
                      activePluginDetail.badges.map((b, idx) => (
                        <span
                          key={idx}
                          className={`text-[10px] font-medium px-1.5 py-0.5 rounded border inline-flex items-center gap-1 shadow-2xs whitespace-nowrap ${getMethodBadgeClass(b.type)}`}
                          title={b.title || activePluginDetail.methodBadge.tooltip}
                        >
                          {getMethodIcon(b.type)}
                          <span>{b.text}</span>
                        </span>
                      ))
                    ) : (
                      <span
                        className={`text-[10px] font-medium px-1.5 py-0.5 rounded border inline-flex items-center gap-1 shadow-2xs whitespace-nowrap ${activePluginDetail.methodBadge.badgeClass}`}
                        title={activePluginDetail.methodBadge.tooltip}
                      >
                        {activePluginDetail.methodBadge.icon}
                        <span>{activePluginDetail.methodBadge.label}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Actions Toolbar */}
            <div className="flex items-center gap-2 pt-3 border-t border-[var(--border)]/60 flex-wrap">
              <button
                type="button"
                onClick={() => onTestPluginHealth(activePluginDetail)}
                disabled={testingPluginId === activePluginDetail.id}
                className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 shadow-2xs font-medium cursor-pointer whitespace-nowrap"
                title={t('plugin.testHealth')}
              >
                {testingPluginId === activePluginDetail.id ? (
                  <RefreshCw size={13} className="animate-spin text-[var(--accent)]" />
                ) : (
                  <Zap size={13} className="text-amber-400" />
                )}
                <span>
                  {testingPluginId === activePluginDetail.id
                    ? t('plugin.testingHealth')
                    : t('plugin.testHealth')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onOpenPluginLogs(activePluginDetail.id)}
                className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 shadow-2xs font-medium cursor-pointer whitespace-nowrap"
                title={t('plugin.showLogs')}
              >
                <ScrollText size={13} className="text-[var(--accent)]" />
                <span>{t('plugin.showLogs')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activePluginDetail.type === 'native') {
                    onReloadNativePlugins();
                  } else if (activePluginDetail.category === 'ocr') {
                    onReloadOcr();
                  } else {
                    onReloadPlugins();
                  }
                }}
                disabled={isReloadingNative || isReloadingPlugins || isReloadingOcr}
                className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 whitespace-nowrap"
                title={t('plugin.reloadModuleTooltip')}
              >
                <RefreshCw
                  size={13}
                  className={isReloadingNative || isReloadingPlugins || isReloadingOcr ? 'animate-spin' : ''}
                />
                <span>{t('plugin.reloadToolsBtn')}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  api.openPluginsFolder(
                    activePluginDetail.type === 'native'
                      ? 'native'
                      : activePluginDetail.category === 'ocr'
                        ? 'dynamic_ocr'
                        : 'dynamic_translators'
                  )
                }
                className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 whitespace-nowrap"
                title={
                  activePluginDetail.type === 'native'
                    ? t('plugin.openNativeFolder')
                    : t('plugin.openDynamicFolder')
                }
              >
                <FolderOpen size={13} />
                <span>
                  {activePluginDetail.type === 'native'
                    ? t('plugin.folderDllBtn')
                    : t('plugin.folderJsBtn')}
                </span>
              </button>
              {activePluginDetail.type === 'dynamic' && (
                <button
                  type="button"
                  onClick={() => onExportBundle(activePluginDetail.id, activePluginDetail.category)}
                  className="btn-secondary !py-2 !px-3 text-xs flex items-center gap-1.5 cursor-pointer"
                  title={t('plugin.exportBundle')}
                >
                  <Package size={13} className="text-[var(--accent)]" />
                  <span>{t('plugin.exportBundle')}</span>
                </button>
              )}
            </div>
          </div>

          {/* Test Result Banner */}
          {pluginTestResults[activePluginDetail.id] && (
            <div
              className={`p-3.5 rounded-xl border text-xs flex items-start gap-3 transition-all ${
                pluginTestResults[activePluginDetail.id].ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              {pluginTestResults[activePluginDetail.id].ok ? (
                <CheckCircle2 size={18} className="text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <XCircle size={18} className="text-rose-400 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1 flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">
                    {pluginTestResults[activePluginDetail.id].ok
                      ? t('plugin.testSuccess')
                      : t('plugin.testFailed')}
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)]">
                    ⏱️ {pluginTestResults[activePluginDetail.id].duration_ms} ms
                  </span>
                </div>
                <p className="text-xs text-[var(--fg)] leading-relaxed whitespace-pre-wrap">
                  {pluginTestResults[activePluginDetail.id].message}
                </p>
                {pluginTestResults[activePluginDetail.id].details && (
                  <div className="mt-1.5 p-2 rounded bg-[var(--control-bg)]/80 border border-[var(--border)]/50 font-mono text-[11px] text-[var(--fg-dim)] select-text break-all">
                    {pluginTestResults[activePluginDetail.id].details}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onClearPluginTestResult(activePluginDetail.id)}
                className="text-[var(--fg-dim)] hover:text-[var(--fg)] p-1 rounded cursor-pointer"
                title={t('common.close')}
              >
                <X size={13} />
              </button>
            </div>
          )}

          {/* Interactive User Test & Sandbox Section */}
          {detailConfigMeta && (
            <PluginInteractiveTestSection
              key={activePluginDetail.uniqueKey}
              plugin={activePluginDetail}
              formData={formData}
              readiness={detailConfigMeta.readiness}
              onJumpToConfig={() => {
                const target = document.getElementById('plugin-config-section');
                if (!target) return;
                let parent: HTMLElement | null = target.parentElement;
                while (parent) {
                  const style = window.getComputedStyle(parent);
                  if (
                    (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
                    parent.scrollHeight > parent.clientHeight
                  ) {
                    const parentRect = parent.getBoundingClientRect();
                    const targetRect = target.getBoundingClientRect();
                    const nextTop =
                      parent.scrollTop + (targetRect.top - parentRect.top) - 16;
                    parent.scrollTo({
                      top: Math.max(0, nextTop),
                      behavior: 'smooth',
                    });
                    return;
                  }
                  parent = parent.parentElement;
                }
              }}
              onDownloadModel={onDownloadModel}
              isDownloadingModel={
                detailConfigMeta.req
                  ? Boolean(modelDownloading[detailConfigMeta.statusKey])
                  : false
              }
              modelReq={
                detailConfigMeta.req
                  ? {
                      engine: detailConfigMeta.req.engine,
                      modelId: detailConfigMeta.resolvedModelId,
                      isBinaryTool: detailConfigMeta.req.isBinaryTool,
                    }
                  : undefined
              }
            />
          )}

          {/* Section 1: Information */}
          <div className="space-y-2.5">
            <div className="text-sm font-semibold text-[var(--fg-heading)]">
              {t('plugin.detailInfoSection')}
            </div>

            <div className="chatgpt-card divide-y divide-[var(--border)]/35 text-xs">
              <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                <span className="text-[var(--fg-dim)]">{t('plugin.detailModuleType')}</span>
                <span className="font-medium text-[var(--fg)]">
                  {activePluginDetail.type === 'native'
                    ? t('plugin.detailNativeModule')
                    : t('plugin.detailDynamicModule')}
                </span>
              </div>

              <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                <span className="text-[var(--fg-dim)]">{t('plugin.detailDeveloper')}</span>
                <span className="font-medium text-[var(--fg)]">{activePluginDetail.developer}</span>
              </div>

              <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                <span className="text-[var(--fg-dim)]">{t('plugin.detailVersion')}</span>
                <span className="font-mono text-[var(--fg)]">{activePluginDetail.version}</span>
              </div>

              <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                <span className="text-[var(--fg-dim)]">{t('plugin.detailCategoryRole')}</span>
                <span className="font-medium text-[var(--fg)]">{activePluginDetail.categoryBadge}</span>
              </div>

              <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                <span className="text-[var(--fg-dim)]">{t('plugin.detailExecutionMethod')}</span>
                <div className="flex items-center gap-2 flex-wrap">
                  {activePluginDetail.badges && activePluginDetail.badges.length > 0 ? (
                    activePluginDetail.badges.map((b, idx) => (
                      <span
                        key={idx}
                        className={`text-[10.5px] font-medium px-2 py-0.5 rounded border flex items-center gap-1.5 shadow-2xs ${getMethodBadgeClass(b.type)}`}
                        title={b.title}
                      >
                        {getMethodIcon(b.type)}
                        <span>{b.text}</span>
                      </span>
                    ))
                  ) : (
                    <span
                      className={`text-[10.5px] font-medium px-2 py-0.5 rounded border flex items-center gap-1.5 shadow-2xs ${activePluginDetail.methodBadge.badgeClass}`}
                    >
                      {activePluginDetail.methodBadge.icon}
                      <span>{activePluginDetail.methodBadge.label}</span>
                    </span>
                  )}
                  <span className="text-[var(--fg-dim)] text-xs">
                    — {activePluginDetail.methodBadge.tooltip}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                <span className="text-[var(--fg-dim)]">{t('plugin.detailFilePath')}</span>
                <span className="font-mono text-[var(--fg-dim)] text-[11px] truncate" title={activePluginDetail.filePath}>
                  {activePluginDetail.filePath}
                </span>
              </div>

              <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                <span className="text-[var(--fg-dim)]">{t('plugin.detailPluginId')}</span>
                <span className="font-mono text-[var(--accent)] font-semibold">{activePluginDetail.id}</span>
              </div>

              <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                <span className="text-[var(--fg-dim)]">{t('plugin.detailSupportedTech')}</span>
                <span className="text-[var(--fg)] leading-relaxed">{activePluginDetail.supportedMethods}</span>
              </div>

              <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                <span className="text-[var(--fg-dim)]">{t('plugin.detailVerificationStatus')}</span>
                <span className="font-semibold text-emerald-400 font-mono tracking-wider">
                  {activePluginDetail.verificationStatus}
                </span>
              </div>
            </div>
          </div>

          {/* Section 2: Manage Plugin */}
          <div className="space-y-2.5">
            <div className="text-sm font-semibold text-[var(--fg-heading)]">
              {t('plugin.detailManageSection')}
            </div>

            <div className="chatgpt-card divide-y divide-[var(--border)]/35 text-xs">
              <div className="flex items-center justify-between py-3.5 px-4.5 gap-4">
                <div>
                  <div className="font-medium text-sm text-[var(--fg-heading)]">
                    {t('plugin.detailActivityLabel')}
                  </div>
                  <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                    {t('plugin.detailActivityDesc')}
                  </div>
                  {activePluginDetail.isActiveMain && (
                    <div className="text-[11.5px] text-emerald-400 flex items-center gap-1.5 mt-2 font-medium">
                      <Check size={12} />{' '}
                      {t('plugin.detailCurrentlySelectedIn', { category: activePluginDetail.categoryBadge })}
                    </div>
                  )}
                </div>
                <div>
                  <label
                    className="switch"
                    title={
                      activePluginDetail.enabled
                        ? t('plugin.detailEnabledTooltip')
                        : t('plugin.detailDisabledTooltip')
                    }
                  >
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={activePluginDetail.enabled}
                      onChange={(e) => {
                        if (activePluginDetail.onToggle) {
                          activePluginDetail.onToggle(e.target.checked);
                        }
                      }}
                    />
                    <span className="switch-track" />
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-between py-3.5 px-4.5 gap-4">
                <div>
                  <div className="font-medium text-sm text-[var(--fg-heading)]">
                    {t('plugin.detailReloadLabel')}
                  </div>
                  <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                    {t('plugin.detailReloadDesc')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (activePluginDetail.type === 'native') {
                      onReloadNativePlugins();
                    } else if (activePluginDetail.category === 'ocr') {
                      onReloadOcr();
                    } else {
                      onReloadPlugins();
                    }
                  }}
                  disabled={isReloadingNative || isReloadingPlugins || isReloadingOcr}
                  className="btn-secondary !py-1.5 !px-3 text-xs"
                >
                  {t('plugin.reloadToolsBtn')}
                </button>
              </div>

              <div className="flex items-center justify-between py-3.5 px-4.5 gap-4">
                <div>
                  <div className="font-medium text-sm text-[var(--fg-heading)]">
                    {t('plugin.detailPluginId')}
                  </div>
                  <div className="text-xs text-[var(--fg-dim)] mt-0.5 font-mono">
                    {activePluginDetail.id}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void copyPluginId(activePluginDetail.id, activePluginDetail.id);
                  }}
                  className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5"
                >
                  {isPluginIdCopied(activePluginDetail.id) ? (
                    <Check size={13} className="text-emerald-400" />
                  ) : (
                    <Copy size={13} />
                  )}
                  <span>
                    {isPluginIdCopied(activePluginDetail.id)
                      ? t('plugin.copiedIdBtn')
                      : t('plugin.copyIdBtn')}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Section 3: Configuration & API Keys */}
          <div id="plugin-config-section" className="space-y-2.5 scroll-mt-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold text-[var(--fg-heading)] flex items-center gap-2">
                <KeyRound size={15} className="text-[var(--accent)]" />
                <span>{t('plugin.detailConfigSection')}</span>
              </div>
              {!activePluginDetail.enabled && (
                <span className="text-[11px] text-amber-400 font-medium">
                  {t('plugin.detailDisabledNotice')}
                </span>
              )}
            </div>

            <div className="chatgpt-card">
              {detailConfigMeta && (
                <PluginConfigRenderer
                  pluginId={detailConfigMeta.configTargetId}
                  descriptor={detailConfigMeta.desc}
                  formData={formData}
                  flat
                  onUpdateField={(fieldId, val) => {
                    const updated = setPluginFieldValue(
                      detailConfigMeta.configTargetId,
                      fieldId,
                      val,
                      formData
                    );
                    onUpdateSettingsImmediate(updated);
                  }}
                  modelStatus={
                    detailConfigMeta.req ? modelStatuses[detailConfigMeta.statusKey] : undefined
                  }
                  isDownloading={
                    detailConfigMeta.req ? modelDownloading[detailConfigMeta.statusKey] : undefined
                  }
                  modelProgress={
                    detailConfigMeta.req ? modelProgresses[detailConfigMeta.statusKey] : undefined
                  }
                  downloadFeedback={
                    detailConfigMeta.req
                      ? modelDownloadFeedback[detailConfigMeta.statusKey]
                      : undefined
                  }
                  onDownloadModel={onDownloadModel}
                  onResetDefaults={() => {
                    const reset = resetPluginConfig(
                      detailConfigMeta.configTargetId,
                      formData,
                      activePluginDetail.configSchema
                    );
                    onUpdateSettingsImmediate(reset);
                    soundEffects.playSuccessChime();
                  }}
                  onOpenModelsFolder={(engine) => api.openModelsFolder(engine)}
                  footer={
                    detailConfigMeta.cleanDetailId === 'custom_llm_translator' ? (
                      <div className="px-4 py-3 flex items-center justify-between gap-2 bg-[var(--control-bg)]/20">
                        <span className="text-[11px] text-[var(--fg-dim)]">
                          {t('plugin.detailAdvancedLlmHint')}
                        </span>
                        <button
                          type="button"
                          onClick={() => onNavigateSettingsView({ settingsTab: 'llm' })}
                          className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 text-[var(--accent)]"
                        >
                          <span>{t('plugin.goToLlmTabBtn')}</span>
                          <ArrowRight size={12} />
                        </button>
                      </div>
                    ) : undefined
                  }
                />
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Header with Integrated Dropzone & Action Toolbar */}
          <PluginHeaderDropzone
            settings={formData}
            onUpdateSettings={onUpdateSettingsPersist}
            onPluginsInstalled={() => {
              onReloadNativePlugins();
              onReloadPlugins();
              onReloadOcr();
            }}
            onReloadAll={() => {
              onReloadNativePlugins();
              onReloadPlugins();
              onReloadOcr();
            }}
            isReloading={isReloadingNative || isReloadingPlugins || isReloadingOcr}
            onCheckUpdates={onCheckPluginUpdates}
            isCheckingUpdates={isCheckingUpdates}
            onTestAllPlugins={onTestAllPlugins}
            isTestingAll={isTestingAll}
            onOpenScaffoldModal={onOpenScaffoldModal}
            alertMessage={alertMessage}
          />

          <PluginCatalogFilterBar
            tabs={[
              { id: 'all', label: t('plugin.filterAll'), count: pluginCounts.total },
              { id: 'ocr', label: t('plugin.filterOcr'), count: pluginCounts.ocr },
              { id: 'translator', label: t('plugin.filterTranslators'), count: pluginCounts.translator },
              { id: 'speech', label: t('plugin.filterSpeech'), count: pluginCounts.speech },
              { id: 'tts', label: t('plugin.filterTts'), count: pluginCounts.tts },
            ]}
            activeCategory={pluginCategoryFilter}
            onCategoryChange={setPluginCategoryFilter}
            searchQuery={pluginSearchQuery}
            onSearchChange={setPluginSearchQuery}
            searchPlaceholder={t('plugin.searchPlaceholder')}
            methodFilter={effectiveMethodFilter}
            onMethodChange={setPluginMethodFilter}
            methodCounts={methodCounts}
            formatFilter={effectiveFormatFilter}
            onFormatChange={setPluginFormatFilter}
            formatCounts={formatCounts}
            includeBuiltinFormat
            statusToggle={{
              active: onlyEnabledPlugins,
              label: t('plugin.filterEnabled'),
              count: enabledPluginCount,
              tooltip: onlyEnabledPlugins ? t('plugin.showAllPlugins') : t('plugin.showOnlyEnabledTooltip'),
              onToggle: () => setOnlyEnabledPlugins((prev) => !prev),
            }}
            filteredCount={filteredPluginItems.length}
            totalInCategoryCount={categoryFilteredItems.length}
            isAnyFilterActive={isAnyPluginFilterActive}
            onClearFilters={handleClearPluginFilters}
          />

          {/* Plugin List Card */}
          <div className="chatgpt-card divide-y divide-[var(--border)]/35 @container">
            {filteredPluginItems.length === 0 ? (
              <div className="p-10 text-center text-xs text-[var(--fg-dim)] flex flex-col items-center justify-center gap-2">
                <Puzzle size={28} className="opacity-30 text-[var(--fg-dim)]" />
                <span className="font-medium">{t('plugin.noMatchingPlugins')}</span>
                {isAnyPluginFilterActive && (
                  <button
                    type="button"
                    onClick={handleClearPluginFilters}
                    className="text-[var(--accent)] hover:underline mt-1 cursor-pointer"
                  >
                    {t('plugin.clearFiltersAndSearch')}
                  </button>
                )}
              </div>
            ) : (
              filteredPluginItems.map((plugin) => {
                const readiness = getPluginReadiness(
                  plugin.id,
                  plugin.category,
                  plugin.enabled,
                  plugin.configSchema
                );
                const updateInfo = pluginUpdates.find((u) => u.id === plugin.id);
                const testRes = pluginTestResults[plugin.id];
                const shortCategory = plugin.categoryBadge ? plugin.categoryBadge.split(' (')[0] : '';

                return (
                  <div
                    key={plugin.uniqueKey}
                    className={`px-4 py-3 flex items-center justify-between gap-3.5 transition-colors group cursor-pointer ${
                      plugin.isActiveMain ? 'bg-[var(--accent)]/5 hover:bg-[var(--accent)]/10' : 'hover:bg-[var(--panel-hover)]/30'
                    }`}
                    onClick={() =>
                      onNavigateSettingsView({
                        settingsTab: 'plugins',
                        pluginSubTab: 'installed',
                        selectedPluginKey: plugin.uniqueKey,
                        selectedPluginName: plugin.name,
                      })
                    }
                  >
                    {/* Left: Avatar + Aligned Two-Line Metadata */}
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border transition-all ${
                          plugin.isActiveMain
                            ? 'bg-[var(--accent)]/15 border-[var(--accent)]/35 text-[var(--accent)] shadow-xs'
                            : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] group-hover:text-[var(--fg)]'
                        }`}
                      >
                        {plugin.icon}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        {/* Line 1: Name + Status Badges Aligned Vertically */}
                        <div className="flex flex-wrap @[640px]:grid @[640px]:grid-cols-[minmax(0,1fr)_98px_84px_140px] @[640px]:items-center gap-x-2 gap-y-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="text-[13.5px] font-semibold text-[var(--fg-heading)] truncate"
                              title={plugin.name}
                            >
                              {plugin.name}
                            </span>
                            {plugin.isActiveMain && (
                              <span
                                className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 inline-flex items-center gap-1 shadow-2xs shrink-0 whitespace-nowrap"
                                title={t('plugin.selectedInCategory', { category: shortCategory || plugin.categoryBadge })}
                              >
                                <Check size={10} />
                                <span>{t('plugin.isActive')}</span>
                              </span>
                            )}
                            {updateInfo && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onUpdateSinglePlugin(updateInfo.manifestUri, updateInfo.id);
                                }}
                                disabled={updatingPluginId === updateInfo.id}
                                className="pill text-[10px] font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/40 hover:bg-amber-500/25 inline-flex items-center gap-1 cursor-pointer animate-pulse shrink-0 whitespace-nowrap"
                                title={t('plugin.updateAvailableTooltip', {
                                  newVersion: updateInfo.newVersion,
                                  currentVersion: updateInfo.currentVersion,
                                })}
                              >
                                {updatingPluginId === updateInfo.id ? (
                                  <Loader2 size={10} className="animate-spin" />
                                ) : (
                                  <RefreshCw size={10} />
                                )}
                                <span>{t('plugin.updateToVersionBtn', { version: updateInfo.newVersion })}</span>
                              </button>
                            )}
                            {testRes && (
                              <span
                                className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full border inline-flex items-center gap-1 shadow-2xs font-mono shrink-0 whitespace-nowrap ${
                                  testRes.ok
                                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                    : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                                }`}
                                title={testRes.message}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${testRes.ok ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                                <span>{testRes.ok ? `${testRes.duration_ms} ms` : t('plugin.errorBadge')}</span>
                              </span>
                            )}
                          </div>

                          <div className="flex items-center min-w-0">
                            <span
                              className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)] whitespace-nowrap truncate max-w-full"
                              title={plugin.originBadge}
                            >
                              {plugin.originBadge}
                            </span>
                          </div>

                          <div className="flex items-center min-w-0">
                            {shortCategory && (
                              <span
                                className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--control-bg)]/60 border border-[var(--border)]/50 text-[var(--fg-dim)] whitespace-nowrap truncate max-w-full"
                                title={plugin.categoryBadge}
                              >
                                {shortCategory}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center @[640px]:justify-end">
                            <span
                              className={`text-[10px] font-medium px-2 py-0.5 rounded-full border inline-flex items-center gap-1.5 shadow-2xs whitespace-nowrap ${readiness.badgeClass}`}
                              title={readiness.hint || readiness.label}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${readiness.dotColor}`} />
                              <span>{readiness.label}</span>
                            </span>
                          </div>
                        </div>

                        {/* Line 2: Description + Right-Aligned Method Badges */}
                        <div className="flex flex-wrap @[640px]:grid @[640px]:grid-cols-[minmax(0,1fr)_auto] @[640px]:items-center gap-x-3 gap-y-1">
                          <div className="text-xs text-[var(--fg-dim)] leading-relaxed truncate" title={plugin.description}>
                            {plugin.description}
                          </div>

                          <div className="flex items-center gap-1 shrink-0 flex-wrap @[640px]:justify-end">
                            {plugin.badges && plugin.badges.length > 0 ? (
                              plugin.badges.map((b, idx) => (
                                <span
                                  key={idx}
                                  className={`text-[10px] font-medium px-1.5 py-0.5 rounded border inline-flex items-center gap-1 shadow-2xs whitespace-nowrap ${getMethodBadgeClass(b.type)}`}
                                  title={b.title || plugin.methodBadge.tooltip}
                                >
                                  {getMethodIcon(b.type)}
                                  <span>{b.text}</span>
                                </span>
                              ))
                            ) : plugin.methodBadge ? (
                              <span
                                className={`text-[10px] font-medium px-1.5 py-0.5 rounded border inline-flex items-center gap-1 shadow-2xs whitespace-nowrap ${plugin.methodBadge.badgeClass}`}
                                title={plugin.methodBadge.tooltip}
                              >
                                {plugin.methodBadge.icon}
                                <span>{plugin.methodBadge.label}</span>
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Right: Actions */}
                    <div
                      className="flex items-center gap-3 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <label
                        className="switch"
                        title={
                          plugin.enabled
                            ? t('plugin.switchEnabledTooltip')
                            : t('plugin.switchDisabledTooltip')
                        }
                      >
                        <input
                          type="checkbox"
                          className="switch-input"
                          checked={plugin.enabled}
                          onChange={(e) => {
                            if (plugin.onToggle) {
                              plugin.onToggle(e.target.checked);
                            }
                          }}
                        />
                        <span className="switch-track" />
                      </label>

                      <button
                        type="button"
                        onClick={() =>
                          onNavigateSettingsView({
                            settingsTab: 'plugins',
                            pluginSubTab: 'installed',
                            selectedPluginKey: plugin.uniqueKey,
                            selectedPluginName: plugin.name,
                          })
                        }
                        className="p-1 text-[var(--fg-dim)]/40 group-hover:text-[var(--fg)] transition-all group-hover:translate-x-0.5 cursor-pointer"
                        title={t('plugin.showDetailsTooltip')}
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
