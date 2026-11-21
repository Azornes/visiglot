/**
 * Pure helpers for the floating Text Selection Action Toolbar (OCR & History views).
 */

export interface SelectionRectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ViewportBounds {
  width: number;
  height: number;
}

export interface FloatingToolbarPosition {
  left: number;
  top: number;
  placement: 'above' | 'below';
}

export const MIN_SELECTION_LENGTH = 2;
export const MAX_SELECTION_LENGTH = 180;

/**
 * Cleans and validates highlighted text for the floating selection action bar.
 * Returns null if the selection is empty, whitespace-only, too short, or overly long.
 */
export function normalizeSelectionSnippet(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (normalized.length < MIN_SELECTION_LENGTH) return null;
  if (normalized.length > MAX_SELECTION_LENGTH) {
    return normalized.slice(0, MAX_SELECTION_LENGTH).trim();
  }
  return normalized;
}

export interface HorizontalBounds {
  minX: number;
  maxX: number;
}

/**
 * Computes clamped viewport coordinates (`position: fixed`) for a floating action bar
 * centered horizontally above (or below, when near top edge) the selection bounding rect.
 * Optionally clamps horizontally within `horizontalBounds` (e.g. main content pane right of sidebar).
 */
export function computeSelectionBarPosition(
  rect: SelectionRectLike,
  viewport: ViewportBounds,
  toolbarWidth = 340,
  toolbarHeight = 36,
  margin = 10,
  horizontalBounds?: HorizontalBounds
): FloatingToolbarPosition {
  const centerX = rect.left + rect.width / 2;
  const halfWidth = toolbarWidth / 2;
  const leftEdge = horizontalBounds ? Math.max(margin, horizontalBounds.minX + margin) : margin;
  const rightEdge = horizontalBounds
    ? Math.min(viewport.width - margin, horizontalBounds.maxX - margin)
    : viewport.width - margin;
  const minLeft = leftEdge + halfWidth;
  const maxLeft = Math.max(minLeft, rightEdge - halfWidth);
  const clampedCenterX = Math.max(minLeft, Math.min(maxLeft, centerX));

  const preferredTop = rect.top - toolbarHeight - 8;
  if (preferredTop >= margin) {
    return {
      left: Math.round(clampedCenterX),
      top: Math.round(preferredTop),
      placement: 'above',
    };
  }

  const belowTop = Math.min(
    Math.max(margin, viewport.height - toolbarHeight - margin),
    rect.top + rect.height + 8
  );
  return {
    left: Math.round(clampedCenterX),
    top: Math.round(belowTop),
    placement: 'below',
  };
}
