import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown } from 'lucide-react';
import type { TFunction } from 'i18next';
import {
  computeModelGrade,
  getDisplayMetricsForItem,
  sortInventoryItems,
  type HardwareTier,
  type ModelInventoryGroup,
  type ModelRuntimeRequirement,
  type ModelSortDir,
  type ModelSortKey,
  type QuantRecommendationOptions,
} from '../../../../utils/modelCenter';
import type {
  AudioCppDownloadProgress,
  RuntimeModelCatalogItem,
  RuntimeModelInventoryItem,
} from '../../../../types';
import {
  getRequiredRuntimeShortName,
  renderGroupIcon,
  type ActiveDownloadState,
} from './modelCenterHelpers';
import { ModelCenterInventoryRow } from './ModelCenterInventoryRow';

export interface ModelCenterGroupCardProps {
  t: TFunction;
  group: ModelInventoryGroup;
  collapsed: boolean;
  hasSearchQuery: boolean;
  expandedVariants: boolean;
  onToggleCollapse: () => void;
  onToggleExpandedVariants: () => void;
  catalogByRef: Map<string, RuntimeModelCatalogItem>;
  activeDownloads: Record<string, ActiveDownloadState>;
  hardwareTier: HardwareTier;
  quantOptions?: QuantRecommendationOptions;
  preferredLanguages: string[];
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
  showHfDetailsInline?: boolean;
}

const SortHeaderButton: React.FC<{
  label: string;
  sortKey: Exclude<ModelSortKey, 'default'>;
  activeKey: ModelSortKey;
  activeDir: ModelSortDir;
  align?: 'center' | 'end';
  title: string;
  onClick: (key: Exclude<ModelSortKey, 'default'>) => void;
}> = ({ label, sortKey, activeKey, activeDir, align = 'center', title, onClick }) => {
  const isActive = activeKey === sortKey;
  return (
    <button
      type="button"
      onClick={() => onClick(sortKey)}
      title={title}
      aria-label={title}
      className={`inline-flex items-center gap-0.5 w-full uppercase tracking-wider text-[10px] font-medium transition-colors cursor-pointer ${
        align === 'end' ? 'justify-end' : 'justify-center'
      } ${
        isActive
          ? 'text-[var(--accent)]'
          : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
      }`}
    >
      <span className="truncate">{label}</span>
      {isActive ? (
        activeDir === 'asc' ? (
          <ArrowUp size={11} className="shrink-0" />
        ) : (
          <ArrowDown size={11} className="shrink-0" />
        )
      ) : (
        <ArrowUpDown size={10} className="shrink-0 opacity-50" />
      )}
    </button>
  );
};

export const ModelCenterGroupCard: React.FC<ModelCenterGroupCardProps> = ({
  t,
  group,
  collapsed,
  hasSearchQuery,
  expandedVariants,
  onToggleCollapse,
  onToggleExpandedVariants,
  catalogByRef,
  activeDownloads,
  hardwareTier,
  quantOptions,
  preferredLanguages,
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
  showHfDetailsInline = false,
}) => {
  const [sortState, setSortState] = useState<{ key: ModelSortKey; dir: ModelSortDir }>({
    key: 'default',
    dir: 'asc',
  });

  const handleToggleSort = (nextKey: Exclude<ModelSortKey, 'default'>) => {
    const defaultDir: ModelSortDir = nextKey === 'speed' ? 'desc' : 'asc';
    const oppositeDir: ModelSortDir = defaultDir === 'asc' ? 'desc' : 'asc';
    setSortState((prev) => {
      if (prev.key !== nextKey) return { key: nextKey, dir: defaultDir };
      if (prev.dir === defaultDir) return { key: nextKey, dir: oppositeDir };
      return { key: 'default', dir: 'asc' };
    });
  };

  const showSecondary =
    hasSearchQuery || group.primaryItems.length === 0 || expandedVariants;

  const { showQuality, showSpeed, showQuant } = useMemo(() => {
    let hasQuality = false;
    let hasSpeed = false;
    let hasQuant = false;
    for (const item of group.allItems) {
      const key = `${item.backend}::${item.configuredReference}`;
      const meta = catalogByRef.get(key);
      if (!hasQuality && computeModelGrade(meta, preferredLanguages) !== null) {
        hasQuality = true;
      }
      const metrics = getDisplayMetricsForItem(
        item,
        meta,
        hardwareTier,
        selectedQuants[key],
        quantOptions
      );
      if (!hasSpeed && metrics.displaySpeed !== null) {
        hasSpeed = true;
      }
      if (!hasQuant && (Boolean(item.installedQuant) || metrics.rowQuants.length > 0)) {
        hasQuant = true;
      }
      if (hasQuality && hasSpeed && hasQuant) break;
    }
    return { showQuality: hasQuality, showSpeed: hasSpeed, showQuant: hasQuant };
  }, [group.allItems, catalogByRef, preferredLanguages, hardwareTier, selectedQuants, quantOptions]);

  const gridTemplate = useMemo(() => {
    const cols = ['minmax(0,1fr)'];
    if (showQuality) cols.push('82px');
    if (showSpeed) cols.push('66px');
    if (showQuant) cols.push('92px');
    cols.push('114px'); // Disk / VRAM
    cols.push('92px'); // Actions
    return cols.join(' ');
  }, [showQuality, showSpeed, showQuant]);

  const visibleItems = useMemo(() => {
    const sortCtx = {
      catalogByRef,
      preferredLanguages,
      hardwareTier,
      selectedQuants,
      quantOptions,
    };
    const sortedPrimary = sortInventoryItems(
      group.primaryItems,
      sortState.key,
      sortState.dir,
      sortCtx
    );
    if (!showSecondary) return sortedPrimary;
    const sortedSecondary = sortInventoryItems(
      group.secondaryItems,
      sortState.key,
      sortState.dir,
      sortCtx
    );
    return [...sortedPrimary, ...sortedSecondary];
  }, [
    group.primaryItems,
    group.secondaryItems,
    showSecondary,
    sortState,
    catalogByRef,
    preferredLanguages,
    hardwareTier,
    selectedQuants,
    quantOptions,
  ]);

  const normalizedPkg = group.package.trim().toLowerCase();
  const showDistinctPackageBadge =
    Boolean(normalizedPkg) &&
    normalizedPkg !== 'native' &&
    normalizedPkg !== 'audio.cpp' &&
    normalizedPkg !== 'audiocpp' &&
    normalizedPkg !== 'transcribe.cpp' &&
    normalizedPkg !== 'transcribe_cpp';

  const toggleText = collapsed ? t('collapsible.expand') : t('collapsible.collapse');
  const renderCapabilityLabel = (cap: string) =>
    t(`modelCenter.capabilities.${cap}`, { defaultValue: cap.toUpperCase() });
  const renderRuntimeBadgeLabel = (kind: ModelRuntimeRequirement) => {
    if (kind === 'audiocpp') return t('modelCenter.engineBadge.audiocpp');
    return t('modelCenter.engineBadge.transcribeCpp');
  };

  return (
    <div className="settings-card full-width">
      <div
        className={`settings-card-header cursor-pointer select-none hover:bg-[var(--panel-hover)] transition-colors gap-2 ${
          collapsed ? '!border-b-0' : ''
        }`}
        onClick={onToggleCollapse}
      >
        <div className="settings-card-title flex-1 min-w-0 flex-wrap @[660px]:flex-nowrap">
          {renderGroupIcon(group.capabilities)}
          <h3 className="truncate min-w-0">
            {group.titleKey
              ? t(group.titleKey, { defaultValue: group.displayName })
              : group.displayName}
          </h3>
          <div className="w-full @[660px]:w-auto @[660px]:ms-auto flex flex-wrap @[660px]:flex-nowrap items-center @[660px]:justify-end gap-1.5 @[660px]:gap-2.5 shrink-0">
            <div className="flex items-center @[660px]:justify-end gap-1 @[660px]:w-28 shrink-0">
              {group.capabilities.map((cap) => (
                <span
                  key={cap}
                  className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--fg-dim)] font-medium whitespace-nowrap"
                >
                  {renderCapabilityLabel(cap)}
                </span>
              ))}
            </div>
            <div className="flex items-center @[660px]:justify-center @[660px]:w-44 shrink-0 gap-1">
              {group.runtimeAvailable ? (
                <span className="text-[10px] px-2 py-0.5 rounded bg-[var(--accent)]/10 border border-[var(--accent)]/25 text-[var(--accent)] font-medium whitespace-nowrap">
                  {renderRuntimeBadgeLabel(group.runtimeKind)}
                </span>
              ) : (
                <span
                  title={t('modelCenter.runtimeMissingHintNamed', {
                    runtime: getRequiredRuntimeShortName(group.runtimeKind),
                  })}
                  className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--c-awaiting_permission)]/15 border border-[var(--c-awaiting_permission)]/30 text-[var(--c-awaiting_permission)] font-medium whitespace-nowrap"
                >
                  {t('modelCenter.runtimeMissingNamed', {
                    runtime: getRequiredRuntimeShortName(group.runtimeKind),
                  })}
                </span>
              )}
              {showDistinctPackageBadge && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-mono whitespace-nowrap">
                  {group.package}
                </span>
              )}
            </div>
            <div className="flex items-center @[660px]:justify-end @[660px]:min-w-24 shrink-0 gap-1">
              {group.hfCacheCount > 0 && (
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded-full font-medium whitespace-nowrap tabular-nums"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--c-processing) 15%, transparent)',
                    color: 'var(--c-processing)',
                  }}
                >
                  {t('modelCenter.groupHfCacheCount', {
                    count: group.hfCacheCount,
                  })}
                </span>
              )}
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-medium whitespace-nowrap tabular-nums ${
                  group.installedCount > 0
                    ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                    : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                }`}
              >
                {t('modelCenter.groupInstalledCount', {
                  installed: group.installedCount,
                  total: group.allItems.length,
                })}
              </span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleCollapse();
          }}
          className="p-1 rounded hover:bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors cursor-pointer flex items-center shrink-0"
          title={toggleText}
          aria-label={toggleText}
          aria-expanded={!collapsed}
        >
          <ChevronDown
            size={15}
            className={`transition-transform duration-200 ${
              collapsed ? '' : 'rotate-180 text-[var(--accent)]'
            }`}
          />
        </button>
      </div>
      {!collapsed && (
        <div className="settings-card-body !p-0 !gap-0">
          <div
            className="hidden @[720px]:grid items-center gap-x-3 px-3.5 py-1.5 border-b border-[var(--border)]/60 border-s-2 border-s-transparent bg-[var(--panel)]/60 text-[10px] uppercase tracking-wider text-[var(--fg-dim)] font-medium"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            <span className="min-w-0 ps-5 truncate">{t('modelCenter.colModel')}</span>
            {showQuality && (
              <SortHeaderButton
                label={t('modelCenter.colQuality')}
                sortKey="quality"
                activeKey={sortState.key}
                activeDir={sortState.dir}
                title={t('modelCenter.sortByTooltip', {
                  column: t('modelCenter.colQuality'),
                })}
                onClick={handleToggleSort}
              />
            )}
            {showSpeed && (
              <SortHeaderButton
                label={t('modelCenter.colSpeed')}
                sortKey="speed"
                activeKey={sortState.key}
                activeDir={sortState.dir}
                title={t('modelCenter.sortByTooltip', {
                  column: t('modelCenter.colSpeed'),
                })}
                onClick={handleToggleSort}
              />
            )}
            {showQuant && (
              <span className="text-center truncate">{t('modelCenter.colQuant')}</span>
            )}
            <SortHeaderButton
              label={t('modelCenter.colSize')}
              sortKey="size"
              activeKey={sortState.key}
              activeDir={sortState.dir}
              align="end"
              title={t('modelCenter.sortByTooltip', {
                column: t('modelCenter.colSize'),
              })}
              onClick={handleToggleSort}
            />
            <span className="text-center truncate">{t('modelCenter.colActions')}</span>
          </div>

          <div className="divide-y divide-[var(--border)]/60">
            {visibleItems.map((item) => {
              const itemKey = `${item.backend}::${item.configuredReference}`;
              return (
                <ModelCenterInventoryRow
                  key={itemKey}
                  t={t}
                  item={item}
                  catalogMeta={catalogByRef.get(itemKey)}
                  activeJob={activeDownloads[itemKey]}
                  activeHfJob={activeDownloads[`${itemKey}::hf`]}
                  hardwareTier={hardwareTier}
                  quantOptions={quantOptions}
                  preferredLanguages={preferredLanguages}
                  catalogPicks={catalogPicks}
                  selectedQuant={selectedQuants[itemKey]}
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
                  gridTemplate={gridTemplate}
                  showQualityCol={showQuality}
                  showSpeedCol={showSpeed}
                  showQuantCol={showQuant}
                  showHfDetailsInline={showHfDetailsInline}
                />
              );
            })}
          </div>

          {group.secondaryItems.length > 0 && !hasSearchQuery && group.primaryItems.length > 0 && (
            <div className="px-3.5 py-2 border-t border-[var(--border)]/60 bg-[var(--panel)]/40">
              <button
                type="button"
                onClick={onToggleExpandedVariants}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                <ChevronDown
                  size={13}
                  className={`transition-transform ${showSecondary ? 'rotate-180' : ''}`}
                />
                {showSecondary
                  ? t('modelCenter.hideMoreVariants')
                  : t('modelCenter.showMoreVariants', {
                      count: group.secondaryItems.length,
                    })}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
