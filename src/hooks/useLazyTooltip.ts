import { useEffect, useRef } from 'react';
import { registerLazyTooltip } from '../shared-ui';

/**
 * Registers a lazy tooltip resolver on the returned element ref so dynamic
 * tooltip strings are computed only on hover or keyboard focus (`data-tooltip-lazy="1"`).
 */
export function useLazyTooltip<T extends HTMLElement = HTMLElement>(
  enabled: boolean,
  getText: () => string
): React.RefObject<T | null> {
  const ref = useRef<T | null>(null);
  const getTextRef = useRef(getText);

  useEffect(() => {
    getTextRef.current = getText;
  });

  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    return registerLazyTooltip(el, () => getTextRef.current());
  }, [enabled]);

  return ref;
}
