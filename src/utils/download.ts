import type { HistoryItem } from '../types';

/**
 * Triggers a client-side file download for a text/data string via DOM Blob and temporary anchor element.
 */
export function downloadTextFile(
  content: string,
  filename: string,
  mimeType: string = 'text/plain;charset=utf-8'
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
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
