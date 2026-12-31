const TAURI_DRAG_REGION_ATTR = 'data-tauri-drag-region';

const CLICKABLE_TAGS = new Set([
  'A',
  'BUTTON',
  'INPUT',
  'SELECT',
  'TEXTAREA',
  'LABEL',
  'SUMMARY',
]);

const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'menuitem',
  'tab',
  'checkbox',
  'radio',
  'switch',
  'option',
]);

interface ElementLike {
  tagName?: string;
  hasAttribute: (name: string) => boolean;
  getAttribute: (name: string) => string | null;
}

function isElementLike(node: unknown): node is ElementLike {
  return (
    typeof node === 'object' &&
    node !== null &&
    typeof (node as ElementLike).hasAttribute === 'function' &&
    typeof (node as ElementLike).getAttribute === 'function'
  );
}

function isClickableElement(el: ElementLike): boolean {
  const tagName = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  const contentEditable = el.getAttribute('contenteditable');
  const tabIndex = el.getAttribute('tabindex');
  const role = el.getAttribute('role');
  return (
    CLICKABLE_TAGS.has(tagName) ||
    (el.hasAttribute('contenteditable') && contentEditable !== 'false') ||
    (el.hasAttribute('tabindex') && tabIndex !== '-1') ||
    (role !== null && INTERACTIVE_ROLES.has(role))
  );
}

/**
 * Mirrors Tauri 2.13's `drag.js` `isDragRegion(composedPath)` matching rules:
 * - bare / `""` / `"true"`: only direct clicks on that element start dragging
 * - `"deep"`: clicks anywhere in the subtree (except nested clickable controls) start dragging
 * - `"false"`: explicitly blocks dragging here and for ancestors
 */
export function isTauriDragRegion(composedPath: readonly unknown[]): boolean {
  if (composedPath.length === 0) return false;
  for (const node of composedPath) {
    if (!isElementLike(node)) continue;

    const attr = node.getAttribute(TAURI_DRAG_REGION_ATTR);
    if (isClickableElement(node) && attr === null) return false;
    if (attr === null) continue;
    if (attr === 'false') return false;
    if (attr === 'deep') return true;
    if (attr === '' || attr === 'true') return node === composedPath[0];
  }
  return false;
}

export interface DragRuntimeInfo {
  userAgent?: string;
  platform?: string;
  hasTauriInternals?: boolean;
}

export function isWindowsTauriRuntime(info?: DragRuntimeInfo): boolean {
  const hasTauriInternals =
    info?.hasTauriInternals ??
    Boolean(
      typeof globalThis !== 'undefined' &&
        (globalThis as unknown as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } })
          .__TAURI_INTERNALS__?.metadata?.currentWindow?.label
    );
  if (!hasTauriInternals) return false;

  const platform = info?.platform ?? (typeof navigator !== 'undefined' ? navigator.platform : '');
  const userAgent = info?.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  return /\bwin/i.test(platform) || /windows/i.test(userAgent);
}

/**
 * Intercepts primary single-click `mousedown` on Tauri drag regions in the capture phase
 * on Windows and routes them through our `start_window_dragging` command instead of
 * `tao`'s `drag_window()`, avoiding `tauri-apps/tao#1470` where `window_state.dragging`
 * gets stuck `true` and permanently disables dragging until a window border resize.
 *
 * Double-clicks (`e.detail === 2`) continue through Tauri's built-in handler.
 */
export function installWindowsDragRegionFix(
  onStartDrag: () => void | Promise<unknown>,
  info?: DragRuntimeInfo
): () => void {
  if (typeof window === 'undefined' || !isWindowsTauriRuntime(info)) {
    return () => {};
  }

  const handleMouseDown = (e: MouseEvent) => {
    if (e.button !== 0 || e.detail !== 1 || e.defaultPrevented) return;
    if (!isTauriDragRegion(e.composedPath())) return;

    e.preventDefault();
    e.stopImmediatePropagation();
    void Promise.resolve(onStartDrag()).catch(() => {});
  };

  window.addEventListener('mousedown', handleMouseDown, true);
  return () => {
    window.removeEventListener('mousedown', handleMouseDown, true);
  };
}
