import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import type { SearchableSelectGroup } from '../common/SearchableSelect';
import {
  countHiddenSelectOptions,
  readHideUnreadyPref,
  reconcileMultiEngineSelection,
  writeHideUnreadyPref,
} from './enginePoolHelpers';

export interface UseHideUnreadyPoolParams {
  storageKey: string;
  buildGroups: (hideUnready: boolean) => SearchableSelectGroup[];
  isMulti: boolean;
  setMultiSelection: Dispatch<SetStateAction<string[]>>;
  defaultFallbackId: string;
}

/**
 * Manages persisted `hideUnready` state, filtered vs full engine groups, hidden count,
 * and automatic multi-engine selection reconciliation for OCR and Translation pools.
 */
export function useHideUnreadyPool({
  storageKey,
  buildGroups,
  isMulti,
  setMultiSelection,
  defaultFallbackId,
}: UseHideUnreadyPoolParams) {
  const [hideUnready, setHideUnready] = useState<boolean>(() =>
    readHideUnreadyPref(storageKey, true)
  );

  const toggleHideUnready = useCallback(() => {
    setHideUnready((prev) => {
      const next = !prev;
      writeHideUnreadyPref(storageKey, next);
      return next;
    });
  }, [storageKey]);

  const allGroups = useMemo<SearchableSelectGroup[]>(
    () => buildGroups(false),
    [buildGroups]
  );

  const visibleGroups = useMemo<SearchableSelectGroup[]>(
    () => (hideUnready ? buildGroups(true) : allGroups),
    [hideUnready, buildGroups, allGroups]
  );

  const hiddenCount = useMemo(
    () => countHiddenSelectOptions(allGroups, visibleGroups),
    [allGroups, visibleGroups]
  );

  useEffect(() => {
    if (!isMulti || !hideUnready) return;
    const lifecycle = { cancelled: false };
    queueMicrotask(() => {
      if (lifecycle.cancelled) return;
      setMultiSelection((prev) =>
        reconcileMultiEngineSelection(prev, visibleGroups, defaultFallbackId)
      );
    });
    return () => {
      lifecycle.cancelled = true;
    };
  }, [isMulti, hideUnready, visibleGroups, defaultFallbackId, setMultiSelection]);

  return {
    hideUnready,
    toggleHideUnready,
    allGroups,
    visibleGroups,
    hiddenCount,
  };
}
