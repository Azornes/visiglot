import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEffects, usePathDropTarget } from '../shared-ui';
import { logger } from '../services/logger.ts';
import {
  importDroppedManagedFile,
  type ManagedFileCategory,
} from '../utils/managedFileDrop.ts';

export interface UseManagedFileDropOptions {
  category: ManagedFileCategory;
  engineId?: string;
  allowedExtensions?: readonly string[];
  disabled?: boolean;
  readOnly?: boolean;
  priority?: number;
  onImported: (importedPath: string) => void;
}

/**
 * Drag-and-drop hook that copies a dropped file into an app-managed folder
 * (`voices`, `sounds`, or `models/<engine>`) before applying the resulting path.
 */
export function useManagedFileDrop({
  category,
  engineId,
  allowedExtensions,
  disabled = false,
  readOnly = false,
  priority = 20,
  onImported,
}: UseManagedFileDropOptions) {
  const [isImporting, setIsImporting] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const clearErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (clearErrorTimerRef.current) {
        clearTimeout(clearErrorTimerRef.current);
      }
    };
  }, []);

  const clearError = useCallback(() => {
    setDropError(null);
    if (clearErrorTimerRef.current) {
      clearTimeout(clearErrorTimerRef.current);
      clearErrorTimerRef.current = null;
    }
  }, []);

  const showError = useCallback((message: string) => {
    setDropError(message);
    if (clearErrorTimerRef.current) {
      clearTimeout(clearErrorTimerRef.current);
    }
    clearErrorTimerRef.current = setTimeout(() => {
      setDropError(null);
      clearErrorTimerRef.current = null;
    }, 5000);
  }, []);

  const handleDropPath = useCallback(
    async (droppedPath: string) => {
      clearError();
      setIsImporting(true);
      try {
        const result = await importDroppedManagedFile({
          sourcePath: droppedPath,
          category,
          engineId,
          allowedExtensions,
        });
        if (!result.ok) {
          logger.error('ManagedFileDrop', 'Failed to import dropped file', result.error);
          soundEffects.playErrorTone();
          showError(result.error);
          return;
        }
        soundEffects.playSuccessChime();
        onImported(result.path);
      } finally {
        setIsImporting(false);
      }
    },
    [allowedExtensions, category, clearError, engineId, onImported, showError]
  );

  const { dropRef, isDragOver, dragProps } = usePathDropTarget({
    disabled: disabled || isImporting,
    readOnly,
    priority,
    onDropPath: (droppedPath) => {
      void handleDropPath(droppedPath);
    },
  });

  return {
    dropRef,
    isDragOver,
    isImporting,
    dropError,
    clearDropError: clearError,
    dragProps,
  };
}
