import React from 'react';
import { formatDate, formatRelativeTime } from '../../i18n';

export function getTextStats(text: string): { words: number; chars: number } {
  const trimmed = text.trim();
  if (!trimmed) return { words: 0, chars: 0 };
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  const chars = trimmed.length;
  return { words, chars };
}

export function parseCustomDate(raw: string): Date | null {
  if (!raw) return null;
  const dmyMatch = raw.match(
    /^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:[,\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/
  );
  if (dmyMatch) {
    const [, d, m, y, h, min, s] = dmyMatch;
    const date = new Date(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(h || 0),
      Number(min || 0),
      Number(s || 0)
    );
    if (!isNaN(date.getTime())) return date;
  }
  const fallback = new Date(raw);
  return isNaN(fallback.getTime()) ? null : fallback;
}

export function isToday(raw: string): boolean {
  const d = parseCustomDate(raw);
  if (!d) return false;
  const now = new Date();
  return (
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear()
  );
}

export function formatTimestamp(raw: string, locale: string): { formatted: string; relative: string } {
  const d = parseCustomDate(raw);
  if (!d) {
    return { formatted: raw, relative: '' };
  }

  const relative = formatRelativeTime(d, locale);
  const formatted = formatDate(
    d,
    {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    },
    locale
  );

  return { formatted, relative };
}

export function highlightMatch(text: string, query: string): React.ReactNode {
  if (!query || !query.trim()) return text;
  const trimmed = query.trim();
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
