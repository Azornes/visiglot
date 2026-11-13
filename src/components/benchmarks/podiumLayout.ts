export const MAX_VISIBLE_PODIUM_CARDS = 4;

export interface PodiumLayoutPlan {
  maxVisibleCards: number;
  ocrScrollable: boolean;
  translatorScrollable: boolean;
  shouldStretchColumns: boolean;
}

/**
 * Computes scroll and alignment behavior for the side-by-side Tested OCR and
 * Tested Translator podium columns. Both columns cap visible height at 4 cards
 * with internal vertical scrolling so neither side leaves empty vertical space.
 */
export function computePodiumLayout(
  ocrCount: number,
  translatorCount: number
): PodiumLayoutPlan {
  const safeOcrCount = Math.max(0, ocrCount);
  const safeTranslatorCount = Math.max(0, translatorCount);

  const ocrScrollable = safeOcrCount > MAX_VISIBLE_PODIUM_CARDS;
  const translatorScrollable = safeTranslatorCount > MAX_VISIBLE_PODIUM_CARDS;

  // When both columns have at least 4 items they hit the same scroll viewport height,
  // so stretching aligns their outer borders to the exact pixel. When one side has <4
  // items (e.g. offline_privacy with 1 translator), keep items-start so it stays compact.
  const shouldStretchColumns =
    safeOcrCount >= MAX_VISIBLE_PODIUM_CARDS &&
    safeTranslatorCount >= MAX_VISIBLE_PODIUM_CARDS;

  return {
    maxVisibleCards: MAX_VISIBLE_PODIUM_CARDS,
    ocrScrollable,
    translatorScrollable,
    shouldStretchColumns,
  };
}
