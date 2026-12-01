import { normalizeSearchText } from '../../shared-ui/utils/quickSearch.ts';

export type OcrTaskKind = 'ocr_capture' | 'ocr_rerun' | 'translate' | 'clipboard';

export type OcrTaskStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface OcrTaskItem {
  id: string;
  kind: OcrTaskKind;
  label: string;
  status: OcrTaskStatus;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  durationMs?: number;
  error?: string;
}

export interface OcrTaskQueueState {
  active: OcrTaskItem | null;
  pending: OcrTaskItem[];
  history: OcrTaskItem[];
}

export const MAX_TASK_HISTORY = 12;

export function createInitialOcrQueueState(): OcrTaskQueueState {
  return {
    active: null,
    pending: [],
    history: [],
  };
}

export function enqueueOcrTask(
  state: OcrTaskQueueState,
  task: Pick<OcrTaskItem, 'id' | 'kind' | 'label'> & { createdAt?: number }
): OcrTaskQueueState {
  const item: OcrTaskItem = {
    id: task.id,
    kind: task.kind,
    label: task.label,
    status: 'queued',
    createdAt: task.createdAt ?? Date.now(),
  };

  return {
    ...state,
    pending: [...state.pending, item],
  };
}

export function startNextOcrTask(
  state: OcrTaskQueueState,
  now: number = Date.now()
): { state: OcrTaskQueueState; started: OcrTaskItem | null } {
  if (state.active || state.pending.length === 0) {
    return { state, started: null };
  }

  const [next, ...rest] = state.pending;
  const started: OcrTaskItem = {
    ...next,
    status: 'running',
    startedAt: now,
  };

  return {
    started,
    state: {
      active: started,
      pending: rest,
      history: state.history,
    },
  };
}

export function completeActiveOcrTask(
  state: OcrTaskQueueState,
  taskId: string,
  now: number = Date.now()
): OcrTaskQueueState {
  if (!state.active || state.active.id !== taskId) {
    return state;
  }

  const finished: OcrTaskItem = {
    ...state.active,
    status: 'completed',
    finishedAt: now,
    durationMs: state.active.startedAt !== undefined ? Math.max(0, now - state.active.startedAt) : 0,
  };

  return {
    active: null,
    pending: state.pending,
    history: [finished, ...state.history].slice(0, MAX_TASK_HISTORY),
  };
}

export function failActiveOcrTask(
  state: OcrTaskQueueState,
  taskId: string,
  error: string,
  now: number = Date.now()
): OcrTaskQueueState {
  if (!state.active || state.active.id !== taskId) {
    return state;
  }

  const failed: OcrTaskItem = {
    ...state.active,
    status: 'failed',
    error,
    finishedAt: now,
    durationMs: state.active.startedAt !== undefined ? Math.max(0, now - state.active.startedAt) : 0,
  };

  return {
    active: null,
    pending: state.pending,
    history: [failed, ...state.history].slice(0, MAX_TASK_HISTORY),
  };
}

export function cancelPendingOcrTasks(
  state: OcrTaskQueueState,
  now: number = Date.now()
): OcrTaskQueueState {
  if (state.pending.length === 0) {
    return state;
  }

  const cancelled: OcrTaskItem[] = state.pending.map((item) => ({
    ...item,
    status: 'cancelled',
    finishedAt: now,
  }));

  return {
    active: state.active,
    pending: [],
    history: [...cancelled.reverse(), ...state.history].slice(0, MAX_TASK_HISTORY),
  };
}

export function isOcrStatusError(message: string): boolean {
  if (!message) return false;
  const trimmed = message.trim();
  const normalized = normalizeSearchText(trimmed);
  return (
    /^(Blad|Error|Fehler)(?:\s|:|$)/i.test(normalized) ||
    /(Blad:|Error:|Fehler:)/i.test(normalized) ||
    /^خطأ(?:\s|:|$)/.test(trimmed) ||
    trimmed.includes('خطأ:')
  );
}
