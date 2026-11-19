import React from 'react';
import { Puzzle, RefreshCw } from 'lucide-react';
import type { DynamicExtensionInfo } from '../../types';
import { useTranslation } from '../../i18n';
import { CollapsibleCard } from '../../shared-ui';

export interface DynamicPluginsCardProps {
  title: string;
  tooltipText: string;
  plugins: DynamicExtensionInfo[];
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onReload: () => void;
  isReloading: boolean;
  reloadMsg?: string | null;
  reloadButtonLabel?: string;
  emptyMessage: string;
  isSelected?: (plugin: DynamicExtensionInfo) => boolean;
  renderAction: (plugin: DynamicExtensionInfo) => React.ReactNode;
}

export const DynamicPluginsCard: React.FC<DynamicPluginsCardProps> = ({
  title,
  tooltipText,
  plugins,
  isCollapsed,
  onToggleCollapse,
  onReload,
  isReloading,
  reloadMsg,
  reloadButtonLabel,
  emptyMessage,
  isSelected = (plugin) => plugin.enabled,
  renderAction,
}) => {
  const { t } = useTranslation();
  const resolvedReloadLabel =
    reloadButtonLabel ?? t('plugin.reloadPluginsBtn', { defaultValue: 'Reload plugins' });

  const badge = (
    <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-medium">
      {plugins.length}{' '}
      {plugins.length === 1
        ? t('plugin.singlePlugin', { defaultValue: 'plugin' })
        : t('plugin.manyPlugins', { defaultValue: 'plugins' })}
    </span>
  );

  const headerActions = (
    <>
      {reloadMsg && (
        <span className="text-xs text-[var(--accent)] font-medium">{reloadMsg}</span>
      )}
      <button
        type="button"
        onClick={onReload}
        disabled={isReloading}
        className="btn btn-secondary text-xs py-1 px-2.5 flex items-center gap-1.5"
        title={t('plugin.reloadFromDiskTooltip', { defaultValue: 'Reload plugins from disk without recompiling' })}
      >
        <RefreshCw size={13} className={isReloading ? 'animate-spin' : ''} />
        <span>
          {isReloading
            ? t('plugin.reloadingLabel', { defaultValue: 'Reloading...' })
            : resolvedReloadLabel}
        </span>
      </button>
    </>
  );

  return (
    <CollapsibleCard
      icon={<Puzzle size={17} color="var(--accent)" />}
      title={title}
      tooltipText={tooltipText}
      badge={badge}
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      headerActions={headerActions}
    >
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {plugins.map((plugin) => {
          const selected = isSelected(plugin);
          return (
            <div
              key={plugin.id}
              className={`p-3 rounded-lg border flex flex-col justify-between transition-all ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--accent)]/10 shadow-xs ring-1 ring-[var(--accent)]/30'
                  : 'border-[var(--border)] bg-[var(--bg-input)]/40 hover:bg-[var(--bg-input)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-semibold text-sm text-[var(--fg)]">{plugin.name}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-input)] text-[var(--fg-dim)] border border-[var(--border)]">
                    v{plugin.version}
                  </span>
                </div>
                <p className="text-xs text-[var(--fg-dim)] line-clamp-2 mb-2">
                  {plugin.description || t('plugin.noDescriptionFallback', { defaultValue: 'No plugin description' })}
                </p>
              </div>

              <div className="pt-2 border-t border-[var(--border)]/60 flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
                <span>
                  {t('plugin.authorPrefix', {
                    author: plugin.author || t('common.unknown', { defaultValue: 'Unknown' }),
                    defaultValue: `Author: ${plugin.author || 'Unknown'}`,
                  })}
                </span>
                {renderAction(plugin)}
              </div>
            </div>
          );
        })}
        {plugins.length === 0 && (
          <div className="col-span-full py-4 text-center text-xs text-[var(--fg-dim)]">
            {emptyMessage}
          </div>
        )}
      </div>
    </CollapsibleCard>
  );
};
