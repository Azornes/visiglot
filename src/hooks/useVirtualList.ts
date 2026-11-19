import { useState, useEffect, useMemo, useCallback, type RefObject } from 'react';
import { calculateVirtualRange, type VirtualListRange } from './virtualListMath';

export interface UseVirtualListOptions {
  containerRef: RefObject<HTMLElement | null>;
  itemCount: number;
  itemHeight: number;
  overscan?: number;
  /** Only activate virtualization when itemCount >= threshold (default: 40) */
  threshold?: number;
}

export interface UseVirtualListResult extends VirtualListRange {
  isVirtualized: boolean;
  onScroll: () => void;
}

export function useVirtualList({
  containerRef,
  itemCount,
  itemHeight,
  overscan = 5,
  threshold = 40,
}: UseVirtualListOptions): UseVirtualListResult {
  const isVirtualized = itemCount >= threshold;
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);

  const onScroll = useCallback(() => {
    const el = containerRef.current;
    if (el) {
      setScrollTop(el.scrollTop);
    }
  }, [containerRef]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !isVirtualized) return;

    const updateHeight = () => {
      const h = el.clientHeight;
      if (h > 0) setViewportHeight(h);
    };

    updateHeight();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateHeight);
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, [containerRef, isVirtualized]);

  const range = useMemo(() => {
    if (!isVirtualized) {
      return {
        startIndex: 0,
        endIndex: itemCount - 1,
        offsetTop: 0,
        totalHeight: itemCount * itemHeight,
        visibleCount: itemCount,
      };
    }
    return calculateVirtualRange({
      itemCount,
      itemHeight,
      viewportHeight,
      scrollTop,
      overscan,
    });
  }, [isVirtualized, itemCount, itemHeight, viewportHeight, scrollTop, overscan]);

  return {
    ...range,
    isVirtualized,
    onScroll,
  };
}
