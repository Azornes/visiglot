import type { HistoryItem } from '../types/index.ts';
import { downloadTextFile } from '../shared-ui/utils/download.ts';

export { downloadTextFile };

export interface TextUploadFileLike {
  name: string;
}

export interface FileInputChangeEventLike<TFile = File> {
  target: {
    files: ArrayLike<TFile> | null;
    value: string;
  };
}

export interface TextUploadReaderLike {
  result: string | ArrayBuffer | null;
  onload: (() => void) | null;
  readAsText: (file: File, encoding?: string) => void;
}

export interface ReadTextUploadFileParams {
  event: FileInputChangeEventLike<File>;
  onLoaded: (text: string, file: TextUploadFileLike) => void;
  createReader?: () => TextUploadReaderLike;
  encoding?: string;
}

/**
 * Extracts the first selected file from a file input change event and clears
 * `event.target.value` so selecting the same file again still triggers `onChange`.
 */
export function takeSelectedInputFile<TFile>(
  event: FileInputChangeEventLike<TFile>
): TFile | null {
  const file = event.target.files?.[0] ?? null;
  event.target.value = '';
  return file;
}

/**
 * Reads the first selected file from an input change event as text via FileReader,
 * clears `event.target.value` for re-selection, and forwards the contents.
 */
export function readTextUploadFile(params: ReadTextUploadFileParams): boolean {
  const { event, onLoaded, createReader = () => new FileReader(), encoding } = params;
  const file = takeSelectedInputFile(event);
  if (!file) return false;
  const reader = createReader();
  reader.onload = () => {
    onLoaded(String(reader.result || ''), file);
  };
  if (encoding !== undefined) {
    reader.readAsText(file, encoding);
  } else {
    reader.readAsText(file);
  }
  return true;
}

/**
 * Extracts the first selected file from an input change event, clears `event.target.value`,
 * and reads its full UTF-8 contents asynchronously via `File.text()`.
 */
export async function readSelectedTextFile(
  event: FileInputChangeEventLike<Pick<File, 'name' | 'text'>>
): Promise<{ file: Pick<File, 'name' | 'text'>; text: string } | null> {
  const file = takeSelectedInputFile(event);
  if (!file) return null;
  const text = await file.text();
  return { file, text };
}

/**
 * Formats a list of HistoryItem records into standard Visiglot text export format.
 */
export function formatHistoryAsTxt(items: HistoryItem[]): string {
  return items
    .map(
      (it, idx) =>
        `#${idx + 1} [${it.timestamp}] [${it.provider}]\nORIGINAL:\n${it.source_text}\nTRANSLATION:\n${
          it.translated_text || ''
        }\n`
    )
    .join('\n' + '='.repeat(40) + '\n\n');
}

/**
 * Exports history items to a timestamped .txt file.
 */
export function exportHistoryTxtFile(items: HistoryItem[], filePrefix: 'ocr-history' | 'ocr-selected'): void {
  if (items.length === 0) return;
  const content = formatHistoryAsTxt(items);
  const dateStr = new Date().toISOString().slice(0, 10);
  downloadTextFile(content, `${filePrefix}-${dateStr}.txt`, 'text/plain;charset=utf-8');
}
