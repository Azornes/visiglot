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
