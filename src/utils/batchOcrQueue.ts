import type { DetectedLine, TextColorProfile } from '../types/index.ts';
import { generateStableId } from './persistentStore.ts';

export type BatchImageStatus = 'queued' | 'ocr' | 'translating' | 'rendering' | 'done' | 'error';

export interface BatchImageItem {
  id: string;
  fileName: string;
  mimeType: string;
  sourceDataUrl: string;
  width: number;
  height: number;
  status: BatchImageStatus;
  recognizedText: string;
  translatedText: string;
  renderedDataUrl?: string;
  lines?: DetectedLine[];
  colorProfile?: TextColorProfile;
  error?: string;
  durationMs?: number;
}

export interface BatchQueueSummary {
  total: number;
  queued: number;
  processing: number;
  done: number;
  error: number;
  progressPct: number;
}

export function createBatchImageItem(params: {
  fileName: string;
  mimeType: string;
  sourceDataUrl: string;
  width?: number;
  height?: number;
}): BatchImageItem {
  return {
    id: generateStableId('batch'),
    fileName: params.fileName.trim() || 'image.png',
    mimeType: params.mimeType || 'image/png',
    sourceDataUrl: params.sourceDataUrl,
    width: params.width || 0,
    height: params.height || 0,
    status: 'queued',
    recognizedText: '',
    translatedText: '',
  };
}

export function enqueueBatchImages(
  existing: readonly BatchImageItem[],
  incoming: readonly BatchImageItem[]
): BatchImageItem[] {
  const seenSignatures = new Set(existing.map((i) => `${i.fileName}::${i.sourceDataUrl.length}`));
  const uniqueIncoming = incoming.filter((item) => {
    const sig = `${item.fileName}::${item.sourceDataUrl.length}`;
    if (seenSignatures.has(sig)) return false;
    seenSignatures.add(sig);
    return true;
  });
  return [...existing, ...uniqueIncoming];
}

export function updateBatchItem(
  items: readonly BatchImageItem[],
  id: string,
  patch: Partial<BatchImageItem>
): BatchImageItem[] {
  return items.map((item) => (item.id === id ? { ...item, ...patch } : item));
}

export function retryFailedBatchItems(items: readonly BatchImageItem[]): BatchImageItem[] {
  return items.map((item) =>
    item.status === 'error'
      ? { ...item, status: 'queued', error: undefined }
      : item
  );
}

export interface BatchInpaintingOptions {
  /** Percentage multiplier for rendered inpainted font size (70..150, default 100). */
  fontScalePct: number;
  /** Opacity percentage for speech bubble / subtitle banner background (40..100, default 92). */
  bgOpacityPct: number;
}

export const DEFAULT_BATCH_INPAINTING_OPTIONS: BatchInpaintingOptions = {
  fontScalePct: 100,
  bgOpacityPct: 92,
};

export function clampInpaintingOptions(
  opts?: Partial<BatchInpaintingOptions>
): BatchInpaintingOptions {
  const rawScale = Number.isFinite(opts?.fontScalePct)
    ? Number(opts?.fontScalePct)
    : DEFAULT_BATCH_INPAINTING_OPTIONS.fontScalePct;
  const rawOpacity = Number.isFinite(opts?.bgOpacityPct)
    ? Number(opts?.bgOpacityPct)
    : DEFAULT_BATCH_INPAINTING_OPTIONS.bgOpacityPct;
  return {
    fontScalePct: Math.min(150, Math.max(70, Math.round(rawScale))),
    bgOpacityPct: Math.min(100, Math.max(40, Math.round(rawOpacity))),
  };
}

/**
 * Natural filename comparator so manga/comic pages sort intuitively (page_2.png before page_10.png).
 */
export function compareNaturalFileNames(a: string, b: string): number {
  const tokensA = a.toLowerCase().split(/(\d+)/);
  const tokensB = b.toLowerCase().split(/(\d+)/);
  const maxLen = Math.max(tokensA.length, tokensB.length);

  for (let i = 0; i < maxLen; i += 1) {
    const partA = tokensA[i] ?? '';
    const partB = tokensB[i] ?? '';
    if (partA === partB) continue;

    const isNumA = /^\d+$/.test(partA);
    const isNumB = /^\d+$/.test(partB);
    if (isNumA && isNumB) {
      const diff = Number(partA) - Number(partB);
      if (diff !== 0) return diff;
      if (partA.length !== partB.length) return partA.length - partB.length;
      continue;
    }

    const cmp = partA.localeCompare(partB);
    if (cmp !== 0) return cmp;
  }

  return a.localeCompare(b);
}

export function sortBatchItemsNaturally(items: readonly BatchImageItem[]): BatchImageItem[] {
  return [...items].sort((a, b) => compareNaturalFileNames(a.fileName, b.fileName));
}

export function moveBatchItem(
  items: readonly BatchImageItem[],
  id: string,
  direction: 'up' | 'down'
): BatchImageItem[] {
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) return [...items];

  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= items.length) return [...items];

  const next = [...items];
  const [moved] = next.splice(index, 1);
  next.splice(targetIndex, 0, moved);
  return next;
}

/**
 * Applies an opacity percentage (0..100) to a hex (#rgb / #rrggbb) or rgb()/rgba() color string.
 */
export function applyOpacityToColor(color: string, opacityPct: number): string {
  const clamped = Math.min(100, Math.max(0, opacityPct));
  const alpha = Number((clamped / 100).toFixed(2));
  const trimmed = (color || '').trim();

  const rgbaMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*[\d.]+)?\s*\)$/i.exec(trimmed);
  if (rgbaMatch) {
    return `rgba(${rgbaMatch[1]}, ${rgbaMatch[2]}, ${rgbaMatch[3]}, ${alpha})`;
  }

  const hex3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(trimmed);
  if (hex3) {
    const r = parseInt(hex3[1] + hex3[1], 16);
    const g = parseInt(hex3[2] + hex3[2], 16);
    const b = parseInt(hex3[3] + hex3[3], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  const hex6 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(trimmed);
  if (hex6) {
    const r = parseInt(hex6[1], 16);
    const g = parseInt(hex6[2], 16);
    const b = parseInt(hex6[3], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  return `rgba(18, 22, 30, ${alpha})`;
}

export function removeBatchItem(items: readonly BatchImageItem[], id: string): BatchImageItem[] {
  return items.filter((item) => item.id !== id);
}

export function getBatchQueueSummary(items: readonly BatchImageItem[]): BatchQueueSummary {
  const total = items.length;
  let queued = 0;
  let processing = 0;
  let done = 0;
  let error = 0;
  for (const item of items) {
    if (item.status === 'queued') queued += 1;
    else if (item.status === 'done') done += 1;
    else if (item.status === 'error') error += 1;
    else processing += 1;
  }
  const completed = done + error;
  const progressPct = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { total, queued, processing, done, error, progressPct };
}

export function formatBatchResultsAsTxt(items: readonly BatchImageItem[]): string {
  return items
    .map((item, idx) => {
      const header = `=== [${idx + 1}/${items.length}] ${item.fileName} (${item.status}) ===`;
      if (item.error) return `${header}\nERROR: ${item.error}\n`;
      return `${header}\n[OCR]\n${item.recognizedText || '(empty)'}\n\n[TRANSLATION]\n${item.translatedText || '(empty)'}\n`;
    })
    .join('\n');
}

export function formatBatchResultsAsJson(items: readonly BatchImageItem[]): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      count: items.length,
      pages: items.map((item) => ({
        fileName: item.fileName,
        status: item.status,
        width: item.width,
        height: item.height,
        recognizedText: item.recognizedText,
        translatedText: item.translatedText,
        durationMs: item.durationMs ?? null,
        error: item.error ?? null,
      })),
    },
    null,
    2
  );
}
