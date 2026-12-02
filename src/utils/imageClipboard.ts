/**
 * Pure helpers for Drag & Drop and Ctrl+V image paste directly onto the OCR workspace.
 */

const SUPPORTED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/bmp',
  'image/gif',
]);

const SUPPORTED_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif'];

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
};

/**
 * Checks whether a local filesystem path points to a supported raster image for OCR.
 */
export function isSupportedImagePath(filePath: string): boolean {
  const lower = filePath.toLowerCase().trim();
  return SUPPORTED_IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/**
 * Reads supported image paths from disk via `@tauri-apps/plugin-fs` into browser `File` objects.
 */
export async function loadImageFilesFromPaths(paths: readonly string[]): Promise<File[]> {
  const imagePaths = paths.filter((p) => isSupportedImagePath(p));
  if (imagePaths.length === 0) return [];
  const { readFile } = await import('@tauri-apps/plugin-fs');
  const files: File[] = [];
  for (const filePath of imagePaths) {
    const fileName = filePath.split(/[\\/]/).pop() || 'image.png';
    const extMatch = fileName.toLowerCase().match(/\.[a-z0-9]+$/);
    const mime = (extMatch && IMAGE_MIME_BY_EXT[extMatch[0]]) || 'image/png';
    const bytes = await readFile(filePath);
    files.push(new File([new Uint8Array(bytes)], fileName, { type: mime }));
  }
  return files;
}

export interface FileLike {
  name: string;
  type: string;
  size?: number;
}

export interface DataTransferItemLike {
  kind?: string;
  type?: string;
  getAsFile?: () => File | null;
}

export interface DataTransferLike {
  files?: ArrayLike<File> | null;
  items?: ArrayLike<DataTransferItemLike> | null;
}

/**
 * Checks whether a File-like object is a supported raster image for OCR.
 */
export function isSupportedImageFile(file: FileLike | null | undefined): boolean {
  if (!file) return false;
  const mime = (file.type || '').toLowerCase().trim();
  if (mime && SUPPORTED_IMAGE_MIME_TYPES.has(mime)) return true;
  const name = (file.name || '').toLowerCase().trim();
  return SUPPORTED_IMAGE_EXTENSIONS.some((ext) => name.endsWith(ext));
}

/**
 * Extracts all supported image File instances from a DragEvent or ClipboardEvent DataTransfer.
 */
export function extractImageFilesFromTransfer(transfer: DataTransferLike | null | undefined): File[] {
  if (!transfer) return [];
  const collected: File[] = [];

  if (transfer.items && transfer.items.length > 0) {
    for (let i = 0; i < transfer.items.length; i++) {
      const item = transfer.items[i];
      if (!item || (item.kind && item.kind !== 'file')) continue;
      const f = typeof item.getAsFile === 'function' ? item.getAsFile() : null;
      if (f && isSupportedImageFile(f)) {
        collected.push(f);
      }
    }
  }

  if (collected.length === 0 && transfer.files && transfer.files.length > 0) {
    for (let i = 0; i < transfer.files.length; i++) {
      const f = transfer.files[i];
      if (f && isSupportedImageFile(f)) {
        collected.push(f);
      }
    }
  }

  return collected;
}

/**
 * Extracts raw base64 payload (without the `data:image/...;base64,` header) for backend OCR APIs.
 */
export function stripDataUrlPrefix(dataUrl: string): string {
  if (!dataUrl) return '';
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

/**
 * Reads a browser File/Blob into a Data URL string.
 */
export function readImageFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

/**
 * Reads a browser File/Blob into a Data URL string and resolves its natural pixel dimensions.
 * Falls back to `width: 0, height: 0` if `Image` is unavailable or fails to decode dimensions.
 */
export async function readImageFileWithDimensions(
  file: Blob
): Promise<{ dataUrl: string; width: number; height: number }> {
  const dataUrl = await readImageFileAsDataUrl(file);
  if (typeof Image === 'undefined') {
    return { dataUrl, width: 0, height: 0 };
  }
  return await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ dataUrl, width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({ dataUrl, width: 0, height: 0 });
    img.src = dataUrl;
  });
}
