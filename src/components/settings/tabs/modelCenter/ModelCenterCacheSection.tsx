import React from 'react';
import { HardDrive } from 'lucide-react';
import type { TFunction } from 'i18next';
import { CollapsibleCard, SettingSection } from '../../../../shared-ui';
import { formatModelBytes } from '../../../../utils/modelCenter';
import type { RuntimeModelCacheSummary } from '../../../../types';

export interface ModelCenterCacheSectionProps {
  t: TFunction;
  cacheSummary: RuntimeModelCacheSummary | null;
  actionBusyKey: string | null;
  cacheEntriesCollapsed: boolean;
  onToggleCacheEntriesCollapsed: () => void;
  onRequestPruneCache: () => void;
}

export const ModelCenterCacheSection: React.FC<ModelCenterCacheSectionProps> = ({
  t,
  cacheSummary,
  actionBusyKey,
  cacheEntriesCollapsed,
  onToggleCacheEntriesCollapsed,
  onRequestPruneCache,
}) => {
  return (
    <SettingSection
      title={t('modelCenter.cacheVramTitle')}
      description={t('modelCenter.cacheVramDesc')}
    >
      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-[var(--fg-dim)] space-y-0.5">
            {cacheSummary?.cacheRoot && (
              <div className="truncate max-w-xl">
                {t('modelCenter.cacheRoot')}: <code>{cacheSummary.cacheRoot}</code>
              </div>
            )}
            <div>
              {t('modelCenter.cacheStats', {
                total: formatModelBytes(cacheSummary?.totalBytes ?? 0),
                reclaimable: formatModelBytes(cacheSummary?.reclaimableBytes ?? 0),
              })}
            </div>
          </div>
          <button
            type="button"
            disabled={
              !cacheSummary ||
              cacheSummary.reclaimableBytes === 0 ||
              actionBusyKey === 'prune-cache'
            }
            onClick={onRequestPruneCache}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 disabled:opacity-50"
          >
            <HardDrive size={13} />
            {t('modelCenter.pruneCache')}
          </button>
        </div>

        {cacheSummary && cacheSummary.entries.length > 0 && (
          <CollapsibleCard
            title={t('modelCenter.cacheEntriesCount', { count: cacheSummary.entries.length })}
            icon={<HardDrive size={14} />}
            isCollapsed={cacheEntriesCollapsed}
            onToggleCollapse={onToggleCacheEntriesCollapsed}
            bodyClassName="!p-0"
          >
            <div className="divide-y divide-[var(--border)]/60 max-h-60 overflow-auto">
              {cacheSummary.entries.map((entry) => (
                <div
                  key={entry.folderName}
                  className="flex items-center justify-between gap-3 px-3 py-1.5 text-[11px]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-mono font-medium text-[var(--fg-heading)] truncate">
                      {entry.repoId}
                    </div>
                    <div
                      className="text-[10px] text-[var(--fg-dim)] truncate"
                      title={entry.location}
                    >
                      {entry.location}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="tabular-nums text-[var(--fg-dim)]">
                      {formatModelBytes(entry.sizeBytes)}
                    </span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                        entry.protected
                          ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                          : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                      }`}
                    >
                      {entry.protected
                        ? t('modelCenter.cacheEntryProtected')
                        : t('modelCenter.cacheEntryUnused')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </CollapsibleCard>
        )}
      </div>
    </SettingSection>
  );
};
