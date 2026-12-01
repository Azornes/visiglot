import { stripDataUrlPrefix } from '../../utils/imageClipboard';

/**
 * Measures asynchronous execution latency in rounded milliseconds.
 */
export async function timed<T>(task: () => Promise<T>): Promise<{ value: T; elapsedMs: number }> {
  const start = performance.now();
  const value = await task();
  return { value, elapsedMs: Math.round(performance.now() - start) };
}

/**
 * Renders high-contrast sample text onto an offscreen canvas PNG for live OCR engine testing.
 */
export function renderOcrTestImageBase64(text: string): { base64: string; dataUrl: string } {
  const cleanText = text.trim() || 'Visiglot OCR Test 2026';
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  const fontSpec = '600 32px "Segoe UI", "Microsoft YaHei", "Meiryo", Arial, sans-serif';
  ctx.font = fontSpec;
  const lines = cleanText.split(/\r?\n/).filter((l) => l.length > 0);
  const measuredWidths = lines.map((line) => ctx.measureText(line).width);
  const maxTextWidth = Math.max(220, ...measuredWidths);

  const paddingX = 48;
  const paddingY = 36;
  const lineHeight = 44;
  canvas.width = Math.max(420, Math.min(1800, Math.ceil(maxTextWidth + paddingX * 2)));
  canvas.height = Math.max(116, Math.ceil(lines.length * lineHeight + paddingY * 2));

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.font = fontSpec;
  ctx.fillStyle = '#111111';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const startY = canvas.height / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, idx) => {
    ctx.fillText(line, canvas.width / 2, startY + idx * lineHeight);
  });

  const dataUrl = canvas.toDataURL('image/png');
  const base64 = stripDataUrlPrefix(dataUrl);
  return { base64, dataUrl };
}
