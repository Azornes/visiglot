import React from 'react';
import {
  ChevronsDownUp,
  ChevronsUpDown,
  Cpu,
  Download,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { TFunction } from 'i18next';
import { EmptyState, SettingSection } from '../../../../shared-ui';
import type {
  HardwareTier,
  ModelCapabilityFilter,
  ModelInventoryGroup,
  QuantRecommendationOptions,
} from '../../../../utils/modelCenter';
import type {
  AudioCppDownloadProgress,
  RuntimeModelCatalogItem,
  RuntimeModelInventoryItem,
} from '../../../../types';
import type { ActiveDownloadState } from './modelCenterHelpers';
import { ModelCenterGroupCard } from './ModelCenterGroupCard';

export interface ModelCenterInventorySectionProps {
  t: TFunction;
  hardwareTier: HardwareTier;
  detectedGpuVramGb: number | null;
  preferFullPrecision: boolean;
  onTogglePreferFullPrecision: () => void;
  quantOptions: QuantRecommendationOptions;
  preferredLanguages: string[];
  pickSummaryLabels: Array<{
    key: string;
    label: string;
    role: 'recommended' | 'fastest' | 'accurate';
  }>;
  filter: ModelCapabilityFilter;
  onFilterChange: (filter: ModelCapabilityFilter) => void;
  commercialSafeOnly: boolean;
  onToggleCommercialSafe: () => void;
  groupedInventory: ModelInventoryGroup[];
  hasSearchQuery: boolean;
  allGroupsCollapsed: boolean;
  onToggleAllGroups: () => void;
  missingDownloadCount: number;
  onDownloadMissingModels: () => Promise<void>;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  isGroupCollapsed: (group: ModelInventoryGroup) => boolean;
  onToggleGroupCollapse: (groupKey: string, currentlyCollapsed: boolean) => void;
  expandedVariants: Record<string, boolean>;
  onToggleExpandedVariants: (groupKey: string) => void;
  catalogByRef: Map<string, RuntimeModelCatalogItem>;
  activeDownloads: Record<string, ActiveDownloadState>;
  catalogPicks: Map<string, 'recommended' | 'fastest' | 'accurate'>;
  selectedQuants: Record<string, string>;
  onSelectQuant: (itemKey: string, quant: string) => void;
  actionBusyKey: string | null;
  isDownloadingDrama: boolean;
  dramaProgress: AudioCppDownloadProgress | null;
  onCancelDownload: (itemKey: string, jobId: string) => void;
  onDownloadDrama3: () => void;
  onStartModelDownload: (item: RuntimeModelInventoryItem, quant?: string) => void;
  onStartHfDownload: (item: RuntimeModelInventoryItem) => void;
  onLoadOrUnloadModel: (item: RuntimeModelInventoryItem) => void;
  onRequestDelete: (item: RuntimeModelInventoryItem) => void;
  onRequestDeleteHf: (item: RuntimeModelInventoryItem) => void;
}

export const ModelCenterInventorySection: React.FC<ModelCenterInventorySectionProps> = ({
  t,
  hardwareTier,
  detectedGpuVramGb,
  preferFullPrecision,
  onTogglePreferFullPrecision,
  quantOptions,
  preferredLanguages,
  pickSummaryLabels,
  filter,
  onFilterChange,
  commercialSafeOnly,
  onToggleCommercialSafe,
  groupedInventory,
  hasSearchQuery,
  allGroupsCollapsed,
  onToggleAllGroups,
  missingDownloadCount,
  onDownloadMissingModels,
  searchQuery,
  onSearchQueryChange,
  isGroupCollapsed,
  onToggleGroupCollapse,
  expandedVariants,
  onToggleExpandedVariants,
  catalogByRef,
  activeDownloads,
  catalogPicks,
  selectedQuants,
  onSelectQuant,
  actionBusyKey,
  isDownloadingDrama,
  dramaProgress,
  onCancelDownload,
  onDownloadDrama3,
  onStartModelDownload,
  onStartHfDownload,
  onLoadOrUnloadModel,
  onRequestDelete,
  onRequestDeleteHf,
}) => {
  return (
    <SettingSection
      title={t('modelCenter.inventoryTitle')}
      description={t('modelCenter.inventoryDesc')}
    >
      <div className="p-4 space-y-4">
        <div
          data-testid="model-center-hardware-advisor"
          className="px-3.5 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <Cpu size={14} className="text-[var(--accent)] shrink-0" />
            <span className="font-medium text-[var(--fg-heading)]">
              {t('modelCenter.hardwareAdvisorTitle')}:
            </span>
            <span
              className="text-[11px] px-2 py-0.5 rounded-full font-medium"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent) 14%, transparent)',
                color: 'var(--accent)',
              }}
            >
              {t(`modelCenter.hardwareTier.${hardwareTier}`)}
              {detectedGpuVramGb != null && hardwareTier !== 'cpu'
                ? ` · ${detectedGpuVramGb.toFixed(1)} GB VRAM`
                : ''}
            </span>
            <span className="text-[11px] text-[var(--fg-dim)]">
              ({preferredLanguages.join(', ')})
            </span>
            {hardwareTier === 'gpu-high' && detectedGpuVramGb != null && (
              <button
                type="button"
                aria-pressed={preferFullPrecision}
                onClick={onTogglePreferFullPrecision}
                title={t('modelCenter.quantModeTooltip')}
                className={`text-[10.5px] px-2 py-0.5 rounded-full border font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  preferFullPrecision
                    ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {preferFullPrecision
                  ? t('modelCenter.quantModeFull')
                  : t('modelCenter.quantModeBalanced')}
              </button>
            )}
          </div>
          {pickSummaryLabels.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {pickSummaryLabels.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => onSearchQueryChange(p.key.split('::')[1] || '')}
                  className="text-[10px] px-2 py-0.5 rounded-full border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)] text-[var(--fg)] transition-colors cursor-pointer"
                  title={t('modelCenter.hardwareAdvisorFilterHint')}
                >
                  <strong className="text-[var(--accent)]">
                    {p.role === 'accurate'
                      ? t('modelCenter.pickAccurate')
                      : p.role === 'fastest'
                        ? t('modelCenter.pickFastest')
                        : t('modelCenter.pickBestFit')}
                    :
                  </strong>{' '}
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            {(['all', 'tts', 'clone', 'lora', 'hfBase', 'asr', 'align', 'diarize', 'installed'] as const).map((chip) => (
              <button
                key={chip}
                type="button"
                data-testid={`model-center-filter-${chip}`}
                onClick={() => onFilterChange(chip)}
                className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  filter === chip
                    ? 'btn-primary'
                    : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {t(`modelCenter.filters.${chip}`)}
              </button>
            ))}
            <button
              type="button"
              data-testid="model-center-filter-commercial-safe"
              aria-pressed={commercialSafeOnly}
              onClick={onToggleCommercialSafe}
              title={t('modelCenter.commercialSafeTooltip', {
                defaultValue: 'Show only MIT / Apache-2.0 / BSD / CC-BY-4.0 models',
              })}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10.5px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                commercialSafeOnly
                  ? 'border-[var(--c-working)] bg-[var(--c-working)]/15 text-[var(--c-working)]'
                  : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
            >
              <ShieldCheck size={11} />
              {t('modelCenter.commercialSafeOnly', { defaultValue: 'Commercial-Safe' })}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {groupedInventory.length > 1 && !hasSearchQuery && (
              <button
                type="button"
                onClick={onToggleAllGroups}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs h-[34px] !py-0 !px-2.5 shrink-0"
              >
                {allGroupsCollapsed ? <ChevronsUpDown size={13} /> : <ChevronsDownUp size={13} />}
                {allGroupsCollapsed ? t('modelCenter.expandAll') : t('modelCenter.collapseAll')}
              </button>
            )}
            {missingDownloadCount > 0 && (
              <button
                type="button"
                onClick={() => void onDownloadMissingModels()}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs h-[34px] !py-0 !px-2.5 shrink-0"
              >
                <Download size={12} />
                {t('modelCenter.downloadMissing', { count: missingDownloadCount })}
              </button>
            )}
            <div className="relative flex-1 sm:w-64">
              <Search
                size={14}
                className="absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none"
              />
              <input
                type="text"
                aria-label={t('modelCenter.searchPlaceholder')}
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                placeholder={t('modelCenter.searchPlaceholder')}
                className="form-input w-full h-[34px] !ps-8 !pe-7 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchQueryChange('')}
                  aria-label={t('common.clear', { defaultValue: 'Clear' })}
                  className="absolute end-2 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>
        </div>

        {groupedInventory.length === 0 ? (
          <EmptyState
            icon={<Cpu size={24} />}
            title={t('modelCenter.emptyTitle')}
            description={t('modelCenter.emptyDesc')}
          />
        ) : (
          <div className="space-y-3 @container">
            {groupedInventory.map((group) => {
              const collapsed = isGroupCollapsed(group);
              return (
                <ModelCenterGroupCard
                  key={group.groupKey}
                  t={t}
                  group={group}
                  collapsed={collapsed}
                  hasSearchQuery={hasSearchQuery}
                  expandedVariants={Boolean(expandedVariants[group.groupKey])}
                  onToggleCollapse={() => onToggleGroupCollapse(group.groupKey, collapsed)}
                  onToggleExpandedVariants={() => onToggleExpandedVariants(group.groupKey)}
                  catalogByRef={catalogByRef}
                  activeDownloads={activeDownloads}
                  hardwareTier={hardwareTier}
                  quantOptions={quantOptions}
                  preferredLanguages={preferredLanguages}
                  catalogPicks={catalogPicks}
                  selectedQuants={selectedQuants}
                  onSelectQuant={onSelectQuant}
                  actionBusyKey={actionBusyKey}
                  isDownloadingDrama={isDownloadingDrama}
                  dramaProgress={dramaProgress}
                  onCancelDownload={onCancelDownload}
                  onDownloadDrama3={onDownloadDrama3}
                  onStartModelDownload={onStartModelDownload}
                  onStartHfDownload={onStartHfDownload}
                  onLoadOrUnloadModel={onLoadOrUnloadModel}
                  onRequestDelete={onRequestDelete}
                  onRequestDeleteHf={onRequestDeleteHf}
                  showHfDetailsInline={filter === 'hfBase'}
                />
              );
            })}
          </div>
        )}
      </div>
    </SettingSection>
  );
};
