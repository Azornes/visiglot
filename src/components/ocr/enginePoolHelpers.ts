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

export function readHideUnreadyPref(storageKey: string, defaultValue = true): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return defaultValue;
  try {
    const stored = window.localStorage.getItem(storageKey);
    return stored === null ? defaultValue : stored === 'true';
  } catch {
    return defaultValue;
  }
}

export function writeHideUnreadyPref(storageKey: string, value: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(storageKey, String(value));
  } catch {
    // Ignore storage quota/availability errors
  }
}

export function countHiddenSelectOptions(
  allGroups: readonly SearchableSelectGroup[],
  visibleGroups: readonly SearchableSelectGroup[]
): number {
  const totalOptions = allGroups.reduce((acc, g) => acc + g.options.length, 0);
  const visibleOptions = visibleGroups.reduce((acc, g) => acc + g.options.length, 0);
  return Math.max(0, totalOptions - visibleOptions);
}

/**
 * Reconciles a multi-engine selection against currently visible groups.
 * Returns the original `prevSelection` reference when no items were filtered out.
 */
export function reconcileMultiEngineSelection(
  prevSelection: string[],
  visibleGroups: readonly SearchableSelectGroup[],
  preferredFallbackId: string
): string[] {
  const availableValues = new Set<string>();
  for (const g of visibleGroups) {
    for (const opt of g.options) {
      availableValues.add(opt.value);
    }
  }

  const readyOnly = prevSelection.filter((id) => availableValues.has(id));
  if (readyOnly.length === 0) {
    const fallback = availableValues.has(preferredFallbackId)
      ? [preferredFallbackId]
      : Array.from(availableValues).slice(0, 2);
    return fallback.length > 0 ? fallback : [preferredFallbackId];
  }
  return readyOnly.length !== prevSelection.length ? readyOnly : prevSelection;
}
