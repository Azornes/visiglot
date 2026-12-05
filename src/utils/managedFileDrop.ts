import { api } from '../api/tauri.ts';

export type ManagedFileCategory = 'voices' | 'sounds' | 'model';

export const AUDIO_SAMPLE_EXTENSIONS = ['wav', 'mp3', 'flac', 'ogg', 'm4a'] as const;

export interface ImportDroppedManagedFileOptions {
  sourcePath: string;
  category: ManagedFileCategory;
  engineId?: string;
  allowedExtensions?: readonly string[];
  importFile?: (
    sourcePath: string,
    category: ManagedFileCategory,
    options?: { engineId?: string; allowedExtensions?: string[] }
  ) => Promise<string>;
}

export type ImportDroppedManagedFileResult =
  | { ok: true; path: string }
  | { ok: false; error: string };

/**
 * Normalizes a list of file extensions (lowercase, without leading dots).
 */
export function normalizeAllowedExtensions(allowedExtensions?: readonly string[]): string[] {
  if (!allowedExtensions || allowedExtensions.length === 0) return [];
  return allowedExtensions
    .map((ext) => ext.trim().replace(/^\.+/, '').toLowerCase())
    .filter(Boolean);
}

/**
 * Checks whether `filePath` matches one of `allowedExtensions` (when non-empty).
 */
export function hasAllowedFileExtension(
  filePath: string,
  allowedExtensions?: readonly string[]
): boolean {
  const normalized = normalizeAllowedExtensions(allowedExtensions);
  if (normalized.length === 0) return true;
  const clean = filePath.trim().replace(/^["']|["']$/g, '');
  const baseName = clean.split(/[\\/]/).pop() ?? '';
  const dotIdx = baseName.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === baseName.length - 1) return false;
  const ext = baseName.slice(dotIdx + 1).toLowerCase();
  return normalized.includes(ext);
}

/**
 * Validates extension locally and copies a dropped file into the target managed folder.
 */
export async function importDroppedManagedFile({
  sourcePath,
  category,
  engineId,
  allowedExtensions,
  importFile = api.importSettingFile,
}: ImportDroppedManagedFileOptions): Promise<ImportDroppedManagedFileResult> {
  const cleanPath = sourcePath.trim().replace(/^["']|["']$/g, '');
  if (!cleanPath) {
    return { ok: false, error: 'Source path is empty.' };
  }

  const normalizedExts = normalizeAllowedExtensions(allowedExtensions);
  if (normalizedExts.length > 0 && !hasAllowedFileExtension(cleanPath, normalizedExts)) {
    return {
      ok: false,
      error: `Unsupported file type. Allowed: ${normalizedExts.map((e) => `.${e}`).join(', ')}`,
    };
  }

  try {
    const importedPath = await importFile(cleanPath, category, {
      engineId,
      allowedExtensions: normalizedExts.length > 0 ? normalizedExts : undefined,
    });
    const trimmedResult = (importedPath || '').trim();
    if (!trimmedResult) {
      return { ok: false, error: 'Target file path returned empty.' };
    }
    return { ok: true, path: trimmedResult };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
