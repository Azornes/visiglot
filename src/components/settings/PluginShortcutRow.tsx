import React from 'react';
import { ArrowRight, Settings } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { SettingRow } from '../../shared-ui';
import { getPluginBadgeClassName, type PluginBadgeTone } from './settingsSharedHelpers';

export interface PluginShortcutRowProps {
  label: string;
  description: string;
  badgeLabel?: string;
  badgeTone?: PluginBadgeTone;
  badgeClassName?: string;
  buttonLabel?: string;
  buttonTooltip: string;
  buttonIcon?: React.ReactNode;
  buttonClassName?: string;
  onClick: () => void;
}

export const PluginShortcutRow: React.FC<PluginShortcutRowProps> = ({
  label,
  description,
  badgeLabel,
  badgeTone = 'success',
  badgeClassName,
  buttonLabel,
  buttonTooltip,
  buttonIcon,
  buttonClassName,
  onClick,
}) => {
  const { t } = useTranslation();

  return (
    <SettingRow
      label={label}
      description={description}
      badge={
        badgeLabel ? (
          <span className={getPluginBadgeClassName(badgeTone, badgeClassName)}>{badgeLabel}</span>
        ) : undefined
      }
      control={
        <button
          type="button"
          onClick={onClick}
          className={`btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5${
            buttonClassName ? ` ${buttonClassName}` : ''
          }`}
          title={buttonTooltip}
        >
          {buttonIcon ?? <Settings size={12} />}
          <span>{buttonLabel ?? t('settings.configurePluginBtn')}</span>
          <ArrowRight size={11} />
        </button>
      }
    />
  );
};
