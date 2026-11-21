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
