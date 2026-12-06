import type { SubtitleEntry } from '../../types/index.ts';

export interface SubtitleTableLayoutOptions {
  showOriginalColumn?: boolean;
  showDubbingColumns?: boolean;
  manualDubColumns?: boolean;
  hasAnyDubData?: boolean;
}

export interface SubtitleTableLayout {
  showOriginalCol: boolean;
  showDubCols: boolean;
  gridColsClass: string;
}

export function resolveSubtitleTableLayout({
  showOriginalColumn = true,
  showDubbingColumns = false,
  manualDubColumns = false,
  hasAnyDubData = false,
}: SubtitleTableLayoutOptions): SubtitleTableLayout {
  const showOriginalCol = Boolean(showOriginalColumn);
  const showDubCols = Boolean(showDubbingColumns || manualDubColumns || hasAnyDubData);

  let gridColsClass: string;
  if (showDubCols && showOriginalCol) {
    gridColsClass = 'grid-cols-[54px_155px_minmax(0,1fr)_minmax(0,1fr)_135px_130px_140px]';
  } else if (showDubCols && !showOriginalCol) {
    gridColsClass = 'grid-cols-[54px_155px_minmax(0,1fr)_135px_130px_140px]';
  } else if (!showOriginalCol) {
    gridColsClass = 'grid-cols-[54px_180px_minmax(0,1fr)]';
  } else {
    gridColsClass = 'grid-cols-[54px_180px_1fr_1fr]';
  }

  return {
    showOriginalCol,
    showDubCols,
    gridColsClass,
  };
}

export interface SubtitleDisplayTextResolution {
  text: string;
  isFallbackOriginal: boolean;
  isEmpty: boolean;
}

export function resolveSubtitleDisplayText(
  entry: Pick<SubtitleEntry, 'original_text' | 'translated_text' | 'is_translated'>,
  showOriginalCol: boolean
): SubtitleDisplayTextResolution {
  if (entry.is_translated) {
    return {
      text: entry.translated_text,
      isFallbackOriginal: false,
      isEmpty: false,
    };
  }

  if (!showOriginalCol && entry.original_text.trim().length > 0) {
    return {
      text: entry.original_text,
      isFallbackOriginal: true,
      isEmpty: false,
    };
  }

  return {
    text: '',
    isFallbackOriginal: false,
    isEmpty: true,
  };
}

export function shouldShowOriginalSubtitleColumn(
  showTranslationPanel: boolean,
  showDubbingPanel: boolean
): boolean {
  return showTranslationPanel || !showDubbingPanel;
}

export interface RecycledTableWindowOptions {
  itemCount: number;
  rowHeight: number;
  viewportHeight: number;
  scrollTop: number;
  overscan: number;
  directRenderThreshold: number;
}

export interface RecycledTableSlot {
  slot: number;
  index: number;
}

export interface RecycledTableWindow {
  isVirtualized: boolean;
  totalHeight: number;
  startIndex: number;
  endIndex: number;
  poolSize: number;
  slots: RecycledTableSlot[];
}

/**
 * Computes a fixed-size ring-buffer slot mapping for virtualized table rows.
 * Slots stay ordered `0 .. poolSize - 1` so React updates recycled DOM rows
 * in-place without unmounting, remounting, or reordering DOM nodes on scroll.
 */
export function computeRecycledTableWindow({
  itemCount,
  rowHeight,
  viewportHeight,
  scrollTop,
  overscan,
  directRenderThreshold,
}: RecycledTableWindowOptions): RecycledTableWindow {
  if (itemCount <= 0 || rowHeight <= 0) {
    return {
      isVirtualized: false,
      totalHeight: 0,
      startIndex: 0,
      endIndex: 0,
      poolSize: 0,
      slots: [],
    };
  }

  const totalHeight = itemCount * rowHeight;
  const isVirtualized = itemCount > directRenderThreshold;

  if (!isVirtualized) {
    const slots: RecycledTableSlot[] = new Array(itemCount);
    for (let i = 0; i < itemCount; i++) {
      slots[i] = { slot: i, index: i };
    }
    return {
      isVirtualized: false,
      totalHeight,
      startIndex: 0,
      endIndex: itemCount,
      poolSize: itemCount,
      slots,
    };
  }

  const safeViewport = Math.max(rowHeight, viewportHeight);
  const safeOverscan = Math.max(0, overscan);
  const visibleCount = Math.max(1, Math.ceil(safeViewport / rowHeight));
  const poolSize = Math.min(itemCount, visibleCount + safeOverscan * 2);
  const rawStart = Math.max(0, Math.floor(Math.max(0, scrollTop) / rowHeight) - safeOverscan);
  const maxStart = Math.max(0, itemCount - poolSize);
  const startIndex = Math.min(rawStart, maxStart);
  const endIndex = startIndex + poolSize;

  const base = startIndex - (startIndex % poolSize);
  const slots: RecycledTableSlot[] = new Array(poolSize);
  for (let slot = 0; slot < poolSize; slot++) {
    let index = base + slot;
    if (index < startIndex) index += poolSize;
    slots[slot] = { slot, index };
  }

  return {
    isVirtualized: true,
    totalHeight,
    startIndex,
    endIndex,
    poolSize,
    slots,
  };
}
