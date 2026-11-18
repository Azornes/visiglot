import React from 'react';
import {
  SearchableSelect as SharedSearchableSelect,
  type SearchableSelectProps as SharedSearchableSelectProps,
  type SearchableSelectOption as SharedSearchableSelectOption,
  type SearchableSelectGroup as SharedSearchableSelectGroup,
  type SearchableSelectBadge,
  type SearchableSelectBadgeType,
} from '../../shared-ui/components/SearchableSelect.tsx';
import { EngineIcon } from './EngineIcons.tsx';
import { TranslatorInfoCard } from './TranslatorInfoCard.tsx';
import type { TranslatorEngineInfo } from '../../utils/translatorDetails.ts';

export type { SearchableSelectBadge, SearchableSelectBadgeType };
export type SearchableSelectOption = SharedSearchableSelectOption<TranslatorEngineInfo>;
export type SearchableSelectGroup = SharedSearchableSelectGroup<TranslatorEngineInfo>;
export type SearchableSelectProps = Omit<
  SharedSearchableSelectProps<TranslatorEngineInfo>,
  'renderOptionIcon' | 'renderGroupIcon' | 'renderInfoCard'
>;

export const SearchableSelect: React.FC<SearchableSelectProps> = (props) => (
  <SharedSearchableSelect<TranslatorEngineInfo>
    {...props}
    renderOptionIcon={(opt, size) => <EngineIcon id={opt.iconId || opt.value} size={size} />}
    renderGroupIcon={(group, size) =>
      group.iconId ? <EngineIcon id={group.iconId} size={size} /> : null
    }
    renderInfoCard={({ info, anchorRect, menuRect, isOpen, onMouseEnter, onMouseLeave }) => (
      <TranslatorInfoCard
        info={info}
        anchorRect={anchorRect}
        menuRect={menuRect}
        isOpen={isOpen}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
      />
    )}
  />
);
