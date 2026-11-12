import { useState, useEffect, useCallback, useRef } from 'react';
import type { ModelDownloadProgress, ModelStatus } from '../types';

/**
 * Builds the canonical map key used to index model statuses, download flags, and progress events.
 */
export function buildModelStatusKey(engine: string, modelId: string): string {
  return `${engine}:${modelId}`;
}

/**
 * Creates the initial optimistic progress payload displayed immediately when a model download starts.
 */
export function createInitialDownloadProgress(
  engine: string,
  modelId: string
): ModelDownloadProgress {
  return {
    engine,
    model_id: modelId,
    file_name: 'Inicjalizacja pobierania...',
    downloaded_bytes: 0,
    total_bytes: 0,
    percent: 0,
    status: 'downloading',
  };
}

/**
 * Returns true when a progress event warrants refreshing the installed status from backend.
 */
export function shouldRefreshStatusFromProgress(
  progress: Pick<ModelDownloadProgress, 'status' | 'percent'>
): boolean {
  return progress.status === 'completed' || progress.percent >= 100;
}

/**
 * Returns true when a progress event marks a terminal state that clears active downloading state.
 */
export function shouldClearDownloadingFromProgress(
  status: ModelDownloadProgress['status']
): boolean {
  return status === 'completed' || status === 'error';
}

export interface UseModelDownloaderOptions {
  checkStatus: (engine: string, modelId: string) => Promise<ModelStatus>;
  download: (engine: string, modelId: string) => Promise<ModelStatus>;
  subscribeProgress: (
    cb: (progress: ModelDownloadProgress) => void
  ) => Promise<() => void>;
  seedInitialProgress?: boolean;
  onCheckStatusError?: (engine: string, modelId: string, err: unknown) => void;
  onSubscribeError?: (err: unknown) => void;
  onBeforeDownload?: (engine: string, modelId: string) => Promise<void> | void;
  onDownloadStart?: (engine: string, modelId: string) => void;
  onDownloadSuccess?: (
    engine: string,
    modelId: string,
    updated: ModelStatus
  ) => void;
  onDownloadError?: (engine: string, modelId: string, err: unknown) => void;
}

export interface UseModelDownloaderResult {
  modelStatuses: Record<string, ModelStatus | null>;
  modelDownloading: Record<string, boolean>;
  modelProgresses: Record<string, ModelDownloadProgress | null>;
  checkModelStatus: (
    engine: string,
    modelId: string
  ) => Promise<ModelStatus | null>;
  handleDownloadModel: (engine: string, modelId: string) => Promise<void>;
}

/**
 * Shared React hook coordinating model installation status checks, downloads,
 * and backend `model-download-progress` event subscriptions.
 */
export function useModelDownloader(
  options: UseModelDownloaderOptions
): UseModelDownloaderResult {
  const [modelStatuses, setModelStatuses] = useState<
    Record<string, ModelStatus | null>
  >({});
  const [modelDownloading, setModelDownloading] = useState<
    Record<string, boolean>
  >({});
  const [modelProgresses, setModelProgresses] = useState<
    Record<string, ModelDownloadProgress | null>
  >({});

  const optionsRef = useRef(options);

  useEffect(() => {
    optionsRef.current = options;
  });

  const checkModelStatus = useCallback(
    async (engine: string, modelId: string): Promise<ModelStatus | null> => {
      if (!engine || !modelId) return null;
      try {
        const status = await optionsRef.current.checkStatus(engine, modelId);
        const key = buildModelStatusKey(engine, modelId);
        setModelStatuses((prev) => ({ ...prev, [key]: status }));
        return status;
      } catch (err) {
        optionsRef.current.onCheckStatusError?.(engine, modelId, err);
        return null;
      }
    },
    []
  );

  const handleDownloadModel = useCallback(
    async (engine: string, modelId: string): Promise<void> => {
      const key = buildModelStatusKey(engine, modelId);
      setModelDownloading((prev) => ({ ...prev, [key]: true }));
      optionsRef.current.onDownloadStart?.(engine, modelId);

      if (optionsRef.current.seedInitialProgress) {
        setModelProgresses((prev) => ({
          ...prev,
          [key]: createInitialDownloadProgress(engine, modelId),
        }));
      }

      try {
        await optionsRef.current.onBeforeDownload?.(engine, modelId);
        const updated = await optionsRef.current.download(engine, modelId);
        setModelStatuses((prev) => ({ ...prev, [key]: updated }));
        setModelDownloading((prev) => ({ ...prev, [key]: false }));
        if (optionsRef.current.seedInitialProgress) {
          setModelProgresses((prev) => ({ ...prev, [key]: null }));
        }
        optionsRef.current.onDownloadSuccess?.(engine, modelId, updated);
      } catch (err) {
        setModelDownloading((prev) => ({ ...prev, [key]: false }));
        optionsRef.current.onDownloadError?.(engine, modelId, err);
      }
    },
    []
  );

  useEffect(() => {
    let unlistenFn: (() => void) | undefined;
    optionsRef.current
      .subscribeProgress((progress) => {
        const key = buildModelStatusKey(progress.engine, progress.model_id);
        setModelProgresses((prev) => ({ ...prev, [key]: progress }));

        if (shouldClearDownloadingFromProgress(progress.status)) {
          setModelDownloading((prev) => ({ ...prev, [key]: false }));
        }
        if (shouldRefreshStatusFromProgress(progress)) {
          void checkModelStatus(progress.engine, progress.model_id);
        }
      })
      .then((unlisten) => {
        unlistenFn = unlisten;
      })
      .catch((err) => {
        optionsRef.current.onSubscribeError?.(err);
      });

    return () => {
      if (unlistenFn) unlistenFn();
    };
  }, [checkModelStatus]);

  return {
    modelStatuses,
    modelDownloading,
    modelProgresses,
    checkModelStatus,
    handleDownloadModel,
  };
}
