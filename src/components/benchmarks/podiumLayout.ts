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

export function getPodiumRankBadgeClass(index: number): string {
  if (index === 0) return 'bg-amber-500/20 text-amber-400';
  if (index === 1) return 'bg-slate-400/20 text-slate-300';
  if (index === 2) return 'bg-orange-500/20 text-orange-400';
  return 'bg-[var(--panel)] text-[var(--fg-dim)]';
}

export function getPodiumCardBorderClass(isCurrent: boolean, index: number): string {
  if (isCurrent) return 'border-[var(--accent)]';
  if (index === 0) return 'border-emerald-500/40';
  return 'border-[var(--border)]';
}

export function getProvenanceBadgeClass(
  isSimulated: boolean,
  provenanceKind?: string
): string {
  if (isSimulated) {
    return 'bg-amber-500/15 text-amber-300 border-amber-500/35';
  }
  if (provenanceKind === 'user_pc_live') {
    return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
  }
  return 'bg-sky-500/10 text-sky-300 border-sky-500/30';
}

export function resolveHeadToHeadOpponentId(
  rankedIds: readonly string[],
  engineId: string
): string | null {
  if (rankedIds.length === 0) return null;
  return rankedIds.find((id) => id !== engineId) ?? engineId;
}
