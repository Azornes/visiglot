import React from 'react';
import { formatDate, formatRelativeTime, parseFlexibleDate } from '../../i18n';
import { escapeRegExp } from '../../utils/textFormat';

const HAS_NO_SPACE_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]/u;

export function getTextStats(text: string): { words: number; chars: number } {
  const trimmed = text.trim();
  if (!trimmed) return { words: 0, chars: 0 };
  const chars = trimmed.length;
  if (HAS_NO_SPACE_SCRIPT.test(trimmed) && typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    try {
      const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
      let words = 0;
      for (const part of segmenter.segment(trimmed)) {
        if (part.isWordLike) words += 1;
      }
      if (words > 0) return { words, chars };
    } catch {
      // Fall back to whitespace counting below
    }
  }
  const words = trimmed.split(/\s+/).filter((tok) => /[\p{L}\p{N}]/u.test(tok)).length;
  return { words, chars };
}

export function isToday(raw: string): boolean {
  if (!raw) return false;
  const d = parseFlexibleDate(raw);
  if (isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear()
  );
}

export function formatTimestamp(raw: string, locale: string): { formatted: string; relative: string } {
  const d = raw ? parseFlexibleDate(raw) : new Date(NaN);
  if (isNaN(d.getTime())) {
    return { formatted: raw, relative: '' };
  }

  const relative = formatRelativeTime(d, locale);
  const dateOpts: Intl.DateTimeFormatOptions = {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  };
  const formatted = locale.toLowerCase().startsWith('ar')
    ? new Intl.DateTimeFormat('ar-u-nu-latn', { ...dateOpts, numberingSystem: 'latn' }).format(d)
    : formatDate(d, dateOpts, locale);

  return { formatted, relative };
}

export function highlightMatch(text: string, query: string): React.ReactNode {
  if (!query || !query.trim()) return text;
  const trimmed = query.trim();
  const escaped = escapeRegExp(trimmed);
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));

  return parts.map((part, i) =>
    part.toLowerCase() === trimmed.toLowerCase() ? (
      <mark
        key={i}
        className="bg-amber-500/35 text-amber-100 font-semibold px-0.5 rounded border-b border-amber-400/80"
      >
        {part}
      </mark>
    ) : (
      part
    )
  );
}

/**
 * Compacts long multi-engine provider labels (e.g. `Multi (GoogleFree, bing, ...)`)
 * into `Multi · N` while callers expose the full engine list via `title`.
 */
export function formatProviderChipLabel(provider: string): string {
  const trimmed = (provider || '').trim();
  const multiMatch = /^multi\s*\(([^)]+)\)$/i.exec(trimmed);
  if (multiMatch) {
    const engines = multiMatch[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (engines.length > 2) {
      return `Multi · ${engines.length}`;
    }
  }
  return trimmed;
}
