import { useState } from 'react';

/**
 * Resolves the active sub-tab value when controlled externally or managed locally.
 */
export function resolveControlledSubTab<T extends string>(
  activeProp: T | undefined,
  localValue: T
): T {
  return activeProp ?? localValue;
}

/**
 * Manages a settings sub-tab that supports optional external control via props.
 */
export function useControlledSubTab<T extends string>(
  activeProp: T | undefined,
  onChange: ((next: T) => void) | undefined,
  defaultValue: T
): readonly [T, (next: T) => void] {
  const [localSubTab, setLocalSubTab] = useState<T>(defaultValue);
  const subTab = resolveControlledSubTab(activeProp, localSubTab);
  const setSubTab = (next: T) => {
    if (onChange) onChange(next);
    else setLocalSubTab(next);
  };
  return [subTab, setSubTab] as const;
}
