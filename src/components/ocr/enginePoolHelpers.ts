import type { SearchableSelectGroup, SearchableSelectOption } from '../common/SearchableSelect.tsx';

export interface SelectedEnginePillItem {
  id: string;
  label: string;
  iconId: string;
}

/**
 * Resolves display metadata (`label`, `iconId`) for a list of selected engine IDs
 * from grouped `SearchableSelect` options with a caller-provided matcher and fallback.
 */
export function resolveSelectedEnginePillItems(params: {
  selectedIds: readonly string[];
  groups: readonly SearchableSelectGroup[];
  matchOption?: (option: SearchableSelectOption, id: string) => boolean;
  fallbackLabel?: (id: string) => string;
}): SelectedEnginePillItem[] {
  const {
    selectedIds,
    groups,
    matchOption = (option, id) => option.value === id,
    fallbackLabel = (id) => id,
  } = params;
  const allOpts = groups.flatMap((g) => g.options);
  return selectedIds.map((id) => {
    const opt = allOpts.find((o) => matchOption(o, id));
    return {
      id,
      label: opt?.label || fallbackLabel(id),
      iconId: opt?.iconId || id,
    };
  });
}
