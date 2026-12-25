import type { PronunciationRule } from '../types/index.ts';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function makeRuleId(): string {
  return `pr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function exportPronunciationRulesJson(rules: readonly PronunciationRule[]): string {
  return `${JSON.stringify(
    {
      schema: 'visiglot.pronunciation.v1',
      rules: rules.map((r) => ({
        id: r.id || makeRuleId(),
        term: r.term,
        spoken: r.spoken,
        is_regex: Boolean(r.is_regex),
        case_sensitive: Boolean(r.case_sensitive),
        enabled: r.enabled !== false,
      })),
    },
    null,
    2
  )}\n`;
}

/** Exports enabled literal pronunciation rules as a W3C PLS 1.0 XML lexicon. */
export function exportPronunciationRulesPls(
  rules: readonly PronunciationRule[],
  language = 'pl-PL'
): string {
  const safeLang = (language || 'pl-PL').trim() || 'pl-PL';
  const lexemes = rules
    .filter((r) => r.enabled !== false && !r.is_regex && r.term.trim().length > 0)
    .map(
      (r) =>
        `  <lexeme>\n    <grapheme>${escapeXml(r.term.trim())}</grapheme>\n    <alias>${escapeXml(r.spoken)}</alias>\n  </lexeme>`
    )
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<lexicon version="1.0" xmlns="http://www.w3.org/2005/01/pronunciation-lexicon" alphabet="ipa" xml:lang="${escapeXml(safeLang)}">`,
    lexemes,
    '</lexicon>',
    '',
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}

function normalizeImportedRule(raw: unknown): PronunciationRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const term = typeof obj.term === 'string' ? obj.term.trim() : '';
  const spoken = typeof obj.spoken === 'string' ? obj.spoken : '';
  if (!term) return null;
  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : makeRuleId(),
    term,
    spoken,
    is_regex: Boolean(obj.is_regex ?? obj.isRegex),
    case_sensitive: Boolean(obj.case_sensitive ?? obj.caseSensitive),
    enabled: obj.enabled !== false,
  };
}

/** Parses either Visiglot JSON lexicon or W3C PLS 1.0 XML `<lexeme>` entries. */
export function parsePronunciationRulesImport(content: string): PronunciationRule[] {
  const trimmed = content.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('<')) {
    const out: PronunciationRule[] = [];
    const lexemeRe = /<lexeme\b[^>]*>([\s\S]*?)<\/lexeme>/gi;
    let match: RegExpExecArray | null;
    while ((match = lexemeRe.exec(trimmed)) !== null) {
      const block = match[1];
      const graphemeMatch = /<grapheme\b[^>]*>([\s\S]*?)<\/grapheme>/i.exec(block);
      const aliasMatch =
        /<alias\b[^>]*>([\s\S]*?)<\/alias>/i.exec(block) ??
        /<phoneme\b[^>]*>([\s\S]*?)<\/phoneme>/i.exec(block);
      const term = graphemeMatch ? unescapeXml(graphemeMatch[1]).trim() : '';
      const spoken = aliasMatch ? unescapeXml(aliasMatch[1]).trim() : '';
      if (!term || !spoken) continue;
      out.push({
        id: makeRuleId(),
        term,
        spoken,
        is_regex: false,
        case_sensitive: false,
        enabled: true,
      });
    }
    return out;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [];
  }
  const arr = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { rules?: unknown }).rules)
      ? (parsed as { rules: unknown[] }).rules
      : [];
  const out: PronunciationRule[] = [];
  for (const item of arr) {
    const norm = normalizeImportedRule(item);
    if (norm) out.push(norm);
  }
  return out;
}

export function mergePronunciationRules(
  existing: readonly PronunciationRule[],
  incoming: readonly PronunciationRule[]
): PronunciationRule[] {
  // Dedupe by normalized term + mode so re-importing W3C PLS lexicons (which omit case flags)
  // does not create duplicate entries for existing rules.
  const seen = new Set(
    existing.map((r) => `${r.term.trim().toLowerCase()}|${r.is_regex ? 1 : 0}`)
  );
  const next = [...existing];
  for (const rule of incoming) {
    const key = `${rule.term.trim().toLowerCase()}|${rule.is_regex ? 1 : 0}`;
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(rule);
  }
  return next;
}
