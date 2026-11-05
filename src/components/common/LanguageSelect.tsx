import React from 'react';
import {
  SOURCE_LANGUAGES,
  TARGET_LANGUAGES,
  normalizeLanguageCode,
  type AppLanguage,
} from '../../utils/languages';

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
  const filteredList = filterCodes
    ? baseList.filter((lang) => filterCodes.includes(lang.code) || (includeAuto && lang.code === 'auto'))
    : baseList;

  const selectNode = (
    <select
      id={id}
      value={normValue}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      className={`sort-select text-xs font-medium ${!label ? className : ''} ${selectClassName}`}
    >
      {filteredList.map((lang) => (
        <option key={lang.code} value={lang.code}>
          {lang.flagEmoji} {lang.name} ({lang.englishName})
        </option>
      ))}
    </select>
  );

  if (!label) {
    return selectNode;
  }

  return (
    <div className={`form-group ${className}`}>
      <label htmlFor={id} className="form-label text-[11px] mb-1">{label}</label>
      {selectNode}
    </div>
  );
};
