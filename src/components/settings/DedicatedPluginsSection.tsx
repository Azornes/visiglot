import React from 'react';
import { Puzzle } from 'lucide-react';
import { CollapsibleCard } from '../../shared-ui';
import { PluginShortcutRow, type PluginShortcutRowProps } from './PluginShortcutRow';

export interface DedicatedPluginItem extends PluginShortcutRowProps {
  key: string;
  visible?: boolean;
}

export interface DedicatedPluginsSectionProps {
  title: string;
  isOpen: boolean;
  onToggle: () => void;
  items: DedicatedPluginItem[];
  children?: React.ReactNode;
}

export const DedicatedPluginsSection: React.FC<DedicatedPluginsSectionProps> = ({
  title,
  isOpen,
  onToggle,
  items,
  children,
}) => (
  <CollapsibleCard
    title={title}
    icon={<Puzzle size={15} className="text-[var(--accent)] shrink-0" />}
    isCollapsed={!isOpen}
    onToggleCollapse={onToggle}
    bodyClassName="!p-0"
  >
    {items
      .filter((item) => item.visible !== false)
      .map(({ key, visible: _visible, ...rowProps }) => (
        <PluginShortcutRow key={key} {...rowProps} />
      ))}
    {children}
  </CollapsibleCard>
);
