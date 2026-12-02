import React from 'react';
import { getMethodBadgeClass, type UnifiedPluginItem } from './settingsPluginMetadata';

export interface PluginMethodBadgesProps {
  plugin: Pick<UnifiedPluginItem, 'badges' | 'methodBadge'>;
  getMethodIcon: (type: string) => React.ReactNode;
  variant?: 'compact' | 'detail';
}

export const PluginMethodBadges: React.FC<PluginMethodBadgesProps> = ({
  plugin,
  getMethodIcon,
  variant = 'compact',
}) => {
  const isDetail = variant === 'detail';
  const baseClass = isDetail
    ? 'text-[10.5px] font-medium px-2 py-0.5 rounded border flex items-center gap-1.5 shadow-2xs'
    : 'text-[10px] font-medium px-1.5 py-0.5 rounded border inline-flex items-center gap-1 shadow-2xs whitespace-nowrap';

  if (plugin.badges && plugin.badges.length > 0) {
    return (
      <>
        {plugin.badges.map((b, idx) => (
          <span
            key={idx}
            className={`${baseClass} ${getMethodBadgeClass(b.type)}`}
            title={isDetail ? b.title : b.title || plugin.methodBadge.tooltip}
          >
            {getMethodIcon(b.type)}
            <span>{b.text}</span>
          </span>
        ))}
      </>
    );
  }

  if (!plugin.methodBadge) return null;

  return (
    <span
      className={`${baseClass} ${plugin.methodBadge.badgeClass}`}
      title={isDetail ? undefined : plugin.methodBadge.tooltip}
    >
      {plugin.methodBadge.icon}
      <span>{plugin.methodBadge.label}</span>
    </span>
  );
};
