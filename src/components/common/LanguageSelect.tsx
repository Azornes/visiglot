import React, { useMemo } from 'react';
import {
  SOURCE_LANGUAGES,
  TARGET_LANGUAGES,
  normalizeLanguageCode,
  type AppLanguage,
} from '../../utils/languages';
import { SearchableSelect, type SearchableSelectOption } from './SearchableSelect';

interface LanguageSelectProps {
  value?: string;
  onChange: (code: string) => void;
  includeAuto?: boolean;
  filterCodes?: readonly string[] | string[];
  label?: string;
  id?: string;
  className?: string;
  selectClassName?: string;
  disabled?: boolean;
}

export const LanguageSelect: React.FC<LanguageSelectProps> = ({
  value,
  onChange,
  includeAuto = false,
  filterCodes,
  label,
  id,
  className = '',
  selectClassName = '',
  disabled = false,
}) => {
  const normValue = normalizeLanguageCode(value);

  const baseList: AppLanguage[] = includeAuto ? SOURCE_LANGUAGES : TARGET_LANGUAGES;
  const filteredList = useMemo(() => {
    return filterCodes
      ? baseList.filter((lang) => filterCodes.includes(lang.code) || (includeAuto && lang.code === 'auto'))
      : baseList;
  }, [baseList, filterCodes, includeAuto]);

  const options = useMemo<SearchableSelectOption[]>(() => {
    return filteredList.map((lang) => ({
      value: lang.code,
      label: `${lang.flagEmoji} ${lang.name}`,
      description: lang.englishName !== lang.name ? lang.englishName : undefined,
      badge: lang.code.toUpperCase(),
      badgeType: 'default',
      icon: <span className="text-sm select-none leading-none">{lang.flagEmoji}</span>,
      keywords: [lang.code, lang.name, lang.englishName],
    }));
  }, [filteredList]);

  return (
    <SearchableSelect
      id={id}
      label={label}
      value={normValue}
      onChange={onChange}
      options={options}
      disabled={disabled}
      className={`min-w-0 ${className}`}
      buttonClassName={`py-1.5 ${selectClassName}`}
      placeholder="Wybierz język..."
      searchPlaceholder="Szukaj języka (np. pol, en, chi, ja)..."
    />
  );
};
