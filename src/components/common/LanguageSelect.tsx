import React, { useMemo } from 'react';
import {
  SOURCE_LANGUAGES,
  TARGET_LANGUAGES,
  normalizeLanguageCode,
  type AppLanguage,
} from '../../utils/languages';
import { SearchableSelect, type SearchableSelectOption } from './SearchableSelect';
import { getLocaleFlagIcon } from '../../shared-ui';

interface LanguageSelectProps {
  value?: string;
  onChange: (code: string) => void;
  includeAuto?: boolean;
  filterCodes?: readonly string[] | string[];
  label?: string;
  helpTip?: string;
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
  helpTip,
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
      label: lang.code === 'auto' ? 'Auto Wykryj' : lang.name,
      description:
        lang.code === 'auto'
          ? 'Automatyczne wykrywanie języka źródłowego'
          : lang.englishName !== lang.name
          ? lang.englishName
          : undefined,
      icon: getLocaleFlagIcon(lang.code, 16, 'circle'),
      keywords: [lang.code, lang.name, lang.englishName, 'auto', 'wykryj'],
    }));
  }, [filteredList]);

  return (
    <SearchableSelect
      id={id}
      label={label}
      helpTip={helpTip}
      value={normValue}
      onChange={onChange}
      options={options}
      disabled={disabled}
      className={`min-w-0 ${className}`}
      buttonClassName={
        selectClassName
          ? selectClassName.includes('h-') || selectClassName.includes('min-h-')
            ? selectClassName
            : `h-[36px] min-h-[36px] ${selectClassName}`.trim()
          : 'h-[36px] min-h-[36px]'
      }
      placeholder="Wybierz język..."
      searchPlaceholder="Szukaj języka (np. pol, en, chi, ja)..."
    />
  );
};

