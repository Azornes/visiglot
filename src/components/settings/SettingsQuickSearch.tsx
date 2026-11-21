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
  onSelectTab: (tab: SearchableSettingsTabId) => void;
}

export const SettingsQuickSearch: React.FC<SettingsQuickSearchProps> = ({ onSelectTab }) => {
  const { t } = useTranslation();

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
      onSelect={(tab) => onSelectTab(tab)}
      placeholder={t('settings.quickSearchPlaceholder')}
      ariaLabel={t('settings.quickSearchAria')}
      noResultsLabel={t('settings.quickSearchNoResults')}
    />
  );
};
