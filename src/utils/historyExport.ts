import type { HistoryItem } from '../types/index.ts';

function sanitizeAnkiField(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\t/g, ' ')
    .trim()
    .replace(/\n/g, '<br>');
}

function escapeCsvCell(raw: string): string {
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (/[",\n]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

export function normalizeHistoryTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_-]/gu, '')
    .slice(0, 32);
}

export function collectAllHistoryTags(items: readonly HistoryItem[]): string[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    for (const rawTag of item.tags || []) {
      const tag = normalizeHistoryTag(rawTag);
      if (!tag) continue;
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]) => tag);
}

/**
 * Formats history entries as an Anki-ready TSV deck:
 * Front (source) \t Back (translation) \t Tags (space-separated)
 */
export function formatHistoryAsAnkiTsv(items: readonly HistoryItem[]): string {
  const header = '#separator:tab\n#html:true\n#tags column:3';
  const rows = items
    .filter((item) => item.source_text.trim().length > 0)
    .map((item) => {
      const front = sanitizeAnkiField(item.source_text);
      const back = sanitizeAnkiField(item.translated_text || '');
      const baseTags = [
        'visiglot',
        item.provider ? normalizeHistoryTag(item.provider) : '',
        item.source_lang && item.target_lang
          ? normalizeHistoryTag(`${item.source_lang}_${item.target_lang}`)
          : '',
        ...(item.tags || []).map(normalizeHistoryTag),
      ].filter(Boolean);
      const uniqueTags = Array.from(new Set(baseTags)).join(' ');
      return `${front}\t${back}\t${uniqueTags}`;
    });
  return [header, ...rows].join('\n');
}

/**
 * Formats history entries as standard RFC 4180 CSV (compatible with Excel, Google Sheets, and Anki CSV import).
 */
export function formatHistoryAsCsv(items: readonly HistoryItem[]): string {
  const header = ['Timestamp', 'Provider', 'SourceLang', 'TargetLang', 'Source', 'Translation', 'Favorite', 'Tags'].join(',');
  const rows = items.map((item) =>
    [
      item.timestamp || '',
      item.provider || '',
      item.source_lang || '',
      item.target_lang || '',
      item.source_text || '',
      item.translated_text || '',
      item.is_favorite ? 'true' : 'false',
      (item.tags || []).join(' '),
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [header, ...rows].join('\n');
}

/**
 * Formats history entries as clean Markdown blocks for documentation or study notes.
 */
export function formatHistoryAsMarkdown(items: readonly HistoryItem[]): string {
  const lines: string[] = [
    '# Visiglot Translation History',
    '',
    `Exported entries: **${items.length}**`,
    '',
  ];

  items.forEach((item, idx) => {
    const langPair =
      item.source_lang || item.target_lang
        ? `${item.source_lang || 'auto'} -> ${item.target_lang || '?'}`
        : '';
    const star = item.is_favorite ? ' ★' : '';
    const tagsStr =
      item.tags && item.tags.length > 0
        ? ` | Tags: ${item.tags.map((tag) => `\`#${tag}\``).join(' ')}`
        : '';
    lines.push(`## #${idx + 1} · ${item.provider}${langPair ? ` (${langPair})` : ''}${star}`);
    lines.push(`*${item.timestamp}*${tagsStr}`);
    lines.push('');
    lines.push('**Source**');
    lines.push('');
    lines.push(`> ${item.source_text.replace(/\r?\n/g, '\n> ')}`);
    if (item.translated_text) {
      lines.push('');
      lines.push('**Translation**');
      lines.push('');
      lines.push(item.translated_text);
    }
    lines.push('');
    lines.push('---');
    lines.push('');
  });

  return lines.join('\n').trimEnd() + '\n';
}
