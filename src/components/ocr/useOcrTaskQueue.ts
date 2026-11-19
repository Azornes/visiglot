import { useCallback, useRef, useState } from 'react';
import {
  cancelPendingOcrTasks,
  completeActiveOcrTask,
  createInitialOcrQueueState,
  enqueueOcrTask,
  failActiveOcrTask,
  startNextOcrTask,
  type OcrTaskKind,
  type OcrTaskQueueState,
} from './ocrTaskQueue';

interface PendingExecutor {
  id: string;
  run: () => Promise<void>;
  resolve: () => void;
}

export function useOcrTaskQueue() {
  const [queueState, setQueueState] = useState<OcrTaskQueueState>(() =>
    createInitialOcrQueueState()
  );
  const executorsRef = useRef<Map<string, PendingExecutor>>(new Map());
  const isDrainingRef = useRef(false);
  const seqRef = useRef(0);

  const drainQueue = useCallback(() => {
    if (isDrainingRef.current) return;
    if (executorsRef.current.size === 0) return;

    isDrainingRef.current = true;

    void (async () => {
      try {
        while (executorsRef.current.size > 0) {
          const firstEntry = executorsRef.current.entries().next();
          if (firstEntry.done) break;

          const [taskId, entry] = firstEntry.value;
          executorsRef.current.delete(taskId);
          setQueueState((prev) => startNextOcrTask(prev).state);

          try {
            await entry.run();
            setQueueState((prev) => completeActiveOcrTask(prev, taskId));
          } catch (err) {
            setQueueState((prev) =>
              failActiveOcrTask(prev, taskId, err instanceof Error ? err.message : String(err))
            );
          } finally {
            entry.resolve();
          }
        }
      } finally {
        isDrainingRef.current = false;
      }
    })();
  }, []);

  const enqueueTask = useCallback(
    (kind: OcrTaskKind, label: string, run: () => Promise<void>): Promise<void> => {
      seqRef.current += 1;
      const id = `${kind}-${seqRef.current}-${Date.now()}`;

      return new Promise<void>((resolve) => {
        executorsRef.current.set(id, { id, run, resolve });
        setQueueState((prev) => enqueueOcrTask(prev, { id, kind, label }));
        drainQueue();
      });
    },
    [drainQueue]
  );

  const clearPendingTasks = useCallback(() => {
    for (const entry of executorsRef.current.values()) {
      entry.resolve();
    }
    executorsRef.current.clear();
    setQueueState((prev) => cancelPendingOcrTasks(prev));
  }, []);

  return {
    activeTask: queueState.active,
    pendingCount: queueState.pending.length,
    taskHistory: queueState.history,
    isQueueBusy: queueState.active !== null || queueState.pending.length > 0,
    enqueueTask,
    clearPendingTasks,
  };
}
