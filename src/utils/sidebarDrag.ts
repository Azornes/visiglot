/**
 * Utilities for sidebar edge dragging, resizing, and gesture-to-collapse behavior.
 * Adapted from agent-monitor design system.
 */

export interface SidebarDragConfig {
  /** Width in pixels when the sidebar is collapsed (default: 68) */
  collapsedWidth: number;
  /** Width in pixels when the sidebar is expanded (default: 180) */
  expandedWidth: number;
  /** Minimum drag distance along the axis required to trigger toggle upon release (default: 25) */
  dragThreshold: number;
  /** If dragged below this width when expanded, commit collapse upon release (default: 130) */
  widthCollapseThreshold: number;
  /** If dragged above this width when collapsed, commit expand upon release (default: 110) */
  widthExpandThreshold: number;
}

export const DEFAULT_SIDEBAR_DRAG_CONFIG: SidebarDragConfig = {
  collapsedWidth: 68,
  expandedWidth: 240,
  dragThreshold: 25,
  widthCollapseThreshold: 130,
  widthExpandThreshold: 110,
};

/**
 * Calculates current visual sidebar width during a drag gesture, clamped between collapsed and expanded widths.
 */
export function calculateSidebarDragWidth(
  dragDistance: number,
  startWidth: number,
  _isCollapsed: boolean,
  config: Partial<SidebarDragConfig> = {}
): number {
  const c = { ...DEFAULT_SIDEBAR_DRAG_CONFIG, ...config };
  const rawWidth = startWidth + dragDistance;
  return Math.max(c.collapsedWidth, Math.min(c.expandedWidth, Math.round(rawWidth)));
}

/**
 * Determines whether a drag gesture should commit a collapse or expand state change upon pointer release.
 */
export function shouldCommitSidebarToggle(
  dragDistance: number,
  currentWidth: number,
  wasCollapsed: boolean,
  config: Partial<SidebarDragConfig> = {}
): boolean {
  const c = { ...DEFAULT_SIDEBAR_DRAG_CONFIG, ...config };

  if (wasCollapsed) {
    return dragDistance >= c.dragThreshold || currentWidth >= c.widthExpandThreshold;
  } else {
    return dragDistance <= -c.dragThreshold || currentWidth <= c.widthCollapseThreshold;
  }
}

/**
 * Evaluates edge interaction upon pointer release:
 * - If user clicked without dragging (hasMoved = false), direct click always toggles state.
 * - If user dragged (hasMoved = true), evaluates whether drag threshold/direction committed toggle.
 */
export function shouldToggleSidebarOnPointerUp(
  hasMoved: boolean,
  dragDistance: number,
  currentWidth: number,
  wasCollapsed: boolean,
  config: Partial<SidebarDragConfig> = {}
): boolean {
  if (!hasMoved) {
    return true;
  }
  return shouldCommitSidebarToggle(dragDistance, currentWidth, wasCollapsed, config);
}

/**
 * Normalizes pointer drag delta taking text direction into account.
 */
export function normalizeDragDelta(rawDeltaX: number, isRtl: boolean = false): number {
  return isRtl ? -rawDeltaX : rawDeltaX;
}
