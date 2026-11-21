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
