import { normalizeSearchText } from '../../shared-ui/utils/quickSearch.ts';
import type {
  DetectedLine,
  MultiOcrResult,
  OcrResultPayload,
  ScreenBounds,
  TextColorProfile,
} from '../../types/index.ts';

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

export interface RunBase64OcrPipelineOptions {
  imageBase64: string;
  sourceLanguage: string;
  isMultiOcr: boolean;
  activeSingleOcrEngine: string;
  multiEngines: string[];
  structuredSingle?: boolean;
  skipEmptySingleResult?: boolean;
  startedAtMs?: number;
  nowFn?: () => number;
  ocrImageMulti: (img: string, lang: string, engines: string[]) => Promise<MultiOcrResult[]>;
  ocrImageStructured: (img: string, lang: string, engine: string) => Promise<OcrResultPayload>;
  ocrImageBase64: (img: string, lang: string, engine: string) => Promise<string>;
  onMultiResults: (results: MultiOcrResult[]) => void;
  onPerfOcrMs: (ocrMs: number) => void;
  onResult: (params: {
    recognized: string;
    imageBase64: string;
    ocrMs: number;
    multiResults?: MultiOcrResult[];
    lines?: DetectedLine[];
    colorProfile?: TextColorProfile;
  }) => Promise<void>;
  onEmptyMultiResult: (ocrMs: number) => void;
  onEmptySingleResult?: (ocrMs: number) => void;
}

/**
 * Shared single/multi OCR runner for already-captured base64 images (re-run OCR & pasted/dropped images).
 */
export async function runBase64OcrPipeline(opts: RunBase64OcrPipelineOptions): Promise<void> {
  const now = opts.nowFn ?? (() => performance.now());
  const t0 = opts.startedAtMs ?? now();

  if (opts.isMultiOcr) {
    const results = await opts.ocrImageMulti(
      opts.imageBase64,
      opts.sourceLanguage,
      opts.multiEngines
    );
    const ocrMs = Math.round(now() - t0);
    opts.onMultiResults(results);

    const firstSuccess = results.find((r) => r.success && r.text.trim());
    if (firstSuccess) {
      opts.onPerfOcrMs(ocrMs);
      await opts.onResult({
        recognized: firstSuccess.text,
        imageBase64: opts.imageBase64,
        ocrMs,
        multiResults: results,
      });
    } else {
      opts.onPerfOcrMs(ocrMs);
      opts.onEmptyMultiResult(ocrMs);
    }
    return;
  }

  if (opts.structuredSingle) {
    const ocrRes = await opts.ocrImageStructured(
      opts.imageBase64,
      opts.sourceLanguage,
      opts.activeSingleOcrEngine
    );
    const ocrMs = Math.round(now() - t0);
    const recognized = (ocrRes.recognized_text || '').trim();
    opts.onPerfOcrMs(ocrMs);
    if (!recognized && opts.skipEmptySingleResult) {
      opts.onEmptySingleResult?.(ocrMs);
      return;
    }
    await opts.onResult({
      recognized,
      imageBase64: opts.imageBase64,
      ocrMs,
      lines: ocrRes.lines,
      colorProfile: ocrRes.color_profile,
    });
    return;
  }

  const recognized = await opts.ocrImageBase64(
    opts.imageBase64,
    opts.sourceLanguage,
    opts.activeSingleOcrEngine
  );
  const ocrMs = Math.round(now() - t0);
  opts.onPerfOcrMs(ocrMs);
  await opts.onResult({
    recognized,
    imageBase64: opts.imageBase64,
    ocrMs,
  });
}

export interface ApplyMeasuredOcrPayloadOptions {
  capture: () => Promise<OcrResultPayload | null | undefined>;
  nowFn?: () => number;
  isAborted?: () => boolean;
  requireNonEmptyText?: boolean;
  onBeforeApply?: () => void;
  onPerfOcrMs: (ocrMs: number) => void;
  onOcrResult: (res: OcrResultPayload, ocrMs: number) => Promise<void>;
}

/**
 * Measures a screen OCR capture call, updates timing metrics, and forwards the payload.
 * Returns `true` when the payload was applied, or `false` when cancelled/empty/aborted.
 */
export async function applyMeasuredOcrPayload(
  opts: ApplyMeasuredOcrPayloadOptions
): Promise<boolean> {
  const now = opts.nowFn ?? (() => performance.now());
  const t0 = now();
  const res = await opts.capture();
  if (!res || opts.isAborted?.()) {
    return false;
  }
  if (opts.requireNonEmptyText && !res.recognized_text.trim()) {
    return false;
  }
  opts.onBeforeApply?.();
  const ocrMs = Math.round(now() - t0);
  opts.onPerfOcrMs(ocrMs);
  await opts.onOcrResult(res, ocrMs);
  return true;
}

export interface DispatchGameHudOptions {
  showGameHud: (
    text: string,
    x?: number,
    y?: number,
    width?: number,
    height?: number,
    mode?: string,
    lines?: DetectedLine[],
    colorProfile?: TextColorProfile
  ) => Promise<void>;
  text: string;
  bounds: ScreenBounds;
  gameHudMode?: string;
  lines?: DetectedLine[];
  colorProfile?: TextColorProfile;
  onError?: (error: unknown) => void;
}

/**
 * Shows the Game HUD overlay for the given capture bounds, defaulting mode to `'inplace'`.
 */
export function dispatchGameHud(opts: DispatchGameHudOptions): Promise<void> {
  return opts
    .showGameHud(
      opts.text,
      opts.bounds.x,
      opts.bounds.y,
      opts.bounds.width,
      opts.bounds.height,
      opts.gameHudMode || 'inplace',
      opts.lines,
      opts.colorProfile
    )
    .catch(opts.onError ?? console.error);
}
