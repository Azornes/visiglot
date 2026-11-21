/**
 * Escapes all RegExp metacharacters in a literal string.
 */
export function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Escapes a single RFC 4180 CSV cell, normalizing CRLF to LF and quoting when needed.
 */
export function escapeCsvCell(value: string, options?: { trim?: boolean }): string {
  const normalized = value.replace(/\r\n/g, '\n');
  const clean = options?.trim ? normalized.trim() : normalized;
  if (/[",\n\r]/.test(clean)) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}
