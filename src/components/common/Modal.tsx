import React, { useEffect, useCallback } from 'react';
import { X } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';

function getTauriWindow(): ReturnType<typeof getCurrentWindow> | null {
  if (typeof window === 'undefined') return null;
  const internals = (globalThis as unknown as {
    __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } };
  }).__TAURI_INTERNALS__;
  if (!internals?.metadata?.currentWindow?.label) return null;
  try {
    return getCurrentWindow();
  } catch {
    return null;
  }
}

export interface ModalProps {
  isOpen?: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  headerActions?: React.ReactNode;
  maxWidth?: string | number;
  height?: string | number;
  maxHeight?: string | number;
  className?: string;
  cardClassName?: string;
  bodyClassName?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  closeOnEscape?: boolean;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen = true,
  onClose,
  title,
  subtitle,
  icon,
  headerActions,
  maxWidth,
  height,
  maxHeight,
  className = '',
  cardClassName = '',
  bodyClassName = '',
  children,
  footer,
  closeOnEscape = true,
}) => {
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (closeOnEscape && e.key === 'Escape') {
        onClose();
      }
    },
    [closeOnEscape, onClose]
  );

  useEffect(() => {
    if (!isOpen) return;
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleKeyDown]);

  const handleHeaderMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, textarea, a, [data-tauri-drag-region="false"]')) {
      return;
    }
    const win = getTauriWindow();
    if (win) {
      void win.startDragging().catch(() => {});
    }
  }, []);

  const handleHeaderDoubleClick = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, textarea, a, [data-tauri-drag-region="false"]')) {
      return;
    }
    const win = getTauriWindow();
    if (win) {
      void win.toggleMaximize().catch(() => {});
    }
  }, []);

  if (!isOpen) return null;

  const cardStyle: React.CSSProperties = {
    ...(maxWidth ? { maxWidth } : {}),
    ...(height ? { height } : {}),
    ...(maxHeight ? { maxHeight } : {}),
  };

  return (
    <div className={`modal-overlay ${className}`.trim()}>
      <div className={`modal-card ${cardClassName}`.trim()} style={cardStyle}>
        <div
          data-tauri-drag-region
          onMouseDown={handleHeaderMouseDown}
          onDoubleClick={handleHeaderDoubleClick}
          className="modal-header select-none cursor-default"
        >
          <div data-tauri-drag-region className="flex-1 min-w-0 pointer-events-none">
            {subtitle ? (
              <div data-tauri-drag-region>
                <h3 data-tauri-drag-region>
                  {icon}
                  {title}
                </h3>
                <p data-tauri-drag-region className="text-xs text-[var(--fg-dim)] mt-0.5">
                  {subtitle}
                </p>
              </div>
            ) : (
              <h3 data-tauri-drag-region>
                {icon}
                {title}
              </h3>
            )}
          </div>
          <div
            data-tauri-drag-region="false"
            className="flex items-center gap-2 pointer-events-auto"
          >
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              className="icon-btn"
              style={{ width: '28px', height: '28px' }}
              title="Zamknij"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className={`modal-body ${bodyClassName}`.trim()}>{children}</div>

        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
};
