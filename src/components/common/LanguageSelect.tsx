import React, { useMemo } from 'react';
import {
  SOURCE_LANGUAGES,
  TARGET_LANGUAGES,
  getLanguageDisplayName,
  normalizeLanguageCode,
  type AppLanguage,
} from '../../utils/languages';
import { SearchableSelect, type SearchableSelectOption } from './SearchableSelect';
import { getLocaleFlagIcon } from '../../shared-ui';
import { useTranslation } from '../../i18n';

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
  const { t, i18n } = useTranslation();
  const normValue = normalizeLanguageCode(value);

  const baseList: AppLanguage[] = includeAuto ? SOURCE_LANGUAGES : TARGET_LANGUAGES;
  const filteredList = useMemo(() => {
    return filterCodes
      ? baseList.filter((lang) => filterCodes.includes(lang.code) || (includeAuto && lang.code === 'auto'))
      : baseList;
  }, [baseList, filterCodes, includeAuto]);

  const options = useMemo<SearchableSelectOption[]>(() => {
    return filteredList.map((lang) => {
      const localizedName =
        lang.code === 'auto'
          ? t('common.autoDetectLabel', { defaultValue: 'Auto Detect' })
          : getLanguageDisplayName(lang.code, i18n.language);
      return {
        value: lang.code,
        label: localizedName,
        description:
          lang.code === 'auto'
            ? t('common.autoDetectDesc', { defaultValue: 'Automatically detect source language' })
            : lang.englishName !== localizedName
            ? lang.englishName
            : undefined,
        icon: getLocaleFlagIcon(lang.code, 16, 'circle'),
        keywords: [lang.code, lang.name, lang.englishName, localizedName, 'auto', 'detect'],
      };
    });
  }, [filteredList, t, i18n.language]);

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
      placeholder={t('common.selectLanguagePlaceholder', { defaultValue: 'Select language...' })}
      searchPlaceholder={t('common.searchLanguagePlaceholder', { defaultValue: 'Search language (e.g. pol, en, chi, ja)...' })}
    />
  );
};

