import React, { useMemo } from 'react';
import { useTranslation } from '../../i18n';
import {
  SettingsQuickSearch as SharedSettingsQuickSearch,
  type QuickSearchItem,
} from '../../shared-ui';
import {
  SETTINGS_SEARCH_INDEX,
  type SearchableSettingsTabId,
} from '../../utils/settingsSearch';

export interface SettingsQuickSearchProps {
  onSelectTab: (tab: SearchableSettingsTabId, subTab?: string) => void;
  shortcutLabel?: string;
}

export const SettingsQuickSearch: React.FC<SettingsQuickSearchProps> = ({
  onSelectTab,
  shortcutLabel,
}) => {
  const { t } = useTranslation();

  const subTabById = useMemo(
    () => new Map(SETTINGS_SEARCH_INDEX.map((entry) => [entry.id, entry.subTab])),
    []
  );

  const items = useMemo<QuickSearchItem<SearchableSettingsTabId>[]>(
    () =>
      SETTINGS_SEARCH_INDEX.map((entry) => ({
        id: entry.id,
        targetId: entry.tab,
        title: t(entry.titleKey),
        description: t(entry.descriptionKey),
        keywords: entry.keywords,
      })),
    [t]
  );

  return (
    <SharedSettingsQuickSearch<SearchableSettingsTabId>
      items={items}
      onSelect={(tab, item) => onSelectTab(tab, subTabById.get(item.id))}
      placeholder={t('settings.quickSearchPlaceholder')}
      ariaLabel={t('settings.quickSearchAria')}
      noResultsLabel={t('settings.quickSearchNoResults')}
      shortcutLabel={shortcutLabel}
    />
  );
};
