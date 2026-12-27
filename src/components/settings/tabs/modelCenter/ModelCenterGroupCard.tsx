import React from 'react';
import { ChevronDown } from 'lucide-react';
import type { TFunction } from 'i18next';
import type {
  HardwareTier,
  ModelInventoryGroup,
  ModelRuntimeRequirement,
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
  onLoadOrUnloadModel: (item: RuntimeModelInventoryItem) => void;
  onRequestDelete: (item: RuntimeModelInventoryItem) => void;
}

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
  onLoadOrUnloadModel,
  onRequestDelete,
}) => {
  const showSecondary =
    hasSearchQuery || group.primaryItems.length === 0 || expandedVariants;
  const visibleItems = showSecondary
    ? [...group.primaryItems, ...group.secondaryItems]
    : group.primaryItems;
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
          <h3 className="truncate min-w-0">{group.displayName}</h3>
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
            <div className="flex items-center @[660px]:justify-end @[660px]:w-24 shrink-0">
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
          <div className="hidden sm:flex items-center justify-between gap-3 px-3.5 py-1.5 border-b border-[var(--border)]/60 bg-[var(--panel)]/60 text-[10px] uppercase tracking-wider text-[var(--fg-dim)] font-medium">
            <span className="flex-1 min-w-0">{t('modelCenter.colModel')}</span>
            <div className="flex items-center gap-4 shrink-0">
              <span className="w-16 text-center">{t('modelCenter.colDisk')}</span>
              <span className="w-16 text-center">{t('modelCenter.colVram')}</span>
              <span className="w-28 text-center">{t('modelCenter.colStatus')}</span>
              <span className="w-16 text-center">{t('modelCenter.colActions')}</span>
            </div>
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
                  hardwareTier={hardwareTier}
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
                  onLoadOrUnloadModel={onLoadOrUnloadModel}
                  onRequestDelete={onRequestDelete}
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
