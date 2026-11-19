export interface CommandPaletteEntry {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  keywords?: readonly string[];
  priority?: number;
}

/**
 * Normalizes text for accent- and case-insensitive command palette search.
 * Explicitly folds Polish ł/Ł since Unicode NFD does not decompose them.
 */
export function normalizePaletteText(input: string): string {
  return input
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeQuery(query: string): string[] {
  const normalized = normalizePaletteText(query);
  return normalized ? normalized.split(' ') : [];
}

/**
 * Computes a deterministic relevance score for a command entry against a user query.
 * Returns -1 when any query token fails to match the entry's searchable fields.
 */
export function scoreCommandEntry(entry: CommandPaletteEntry, query: string): number {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) {
    return entry.priority ?? 0;
  }

  const title = normalizePaletteText(entry.title);
  const subtitle = normalizePaletteText(entry.subtitle ?? '');
  const badge = normalizePaletteText(entry.badge ?? '');
  const keywords = (entry.keywords ?? []).map(normalizePaletteText).filter(Boolean);
  const titleWords = title ? title.split(' ') : [];

  let totalScore = 0;

  const fullQuery = tokens.join(' ');
  if (title === fullQuery) {
    totalScore += 160;
  } else if (title.startsWith(fullQuery)) {
    totalScore += 110;
  } else if (title.includes(fullQuery)) {
    totalScore += 65;
  }

  for (const token of tokens) {
    let tokenBest = -1;

    if (title === token) {
      tokenBest = Math.max(tokenBest, 120);
    } else if (title.startsWith(token)) {
      tokenBest = Math.max(tokenBest, 95);
    } else if (titleWords.some((word) => word.startsWith(token))) {
      tokenBest = Math.max(tokenBest, 80);
    } else if (title.includes(token)) {
      tokenBest = Math.max(tokenBest, 55);
    }

    for (const kw of keywords) {
      if (kw === token) {
        tokenBest = Math.max(tokenBest, 75);
      } else if (kw.startsWith(token)) {
        tokenBest = Math.max(tokenBest, 60);
      } else if (kw.includes(token)) {
        tokenBest = Math.max(tokenBest, 42);
      }
    }

    if (badge) {
      if (badge === token) {
        tokenBest = Math.max(tokenBest, 50);
      } else if (badge.startsWith(token)) {
        tokenBest = Math.max(tokenBest, 38);
      } else if (badge.includes(token)) {
        tokenBest = Math.max(tokenBest, 26);
      }
    }

    if (subtitle) {
      if (subtitle.startsWith(token)) {
        tokenBest = Math.max(tokenBest, 36);
      } else if (subtitle.includes(token)) {
        tokenBest = Math.max(tokenBest, 24);
      }
    }

    if (tokenBest < 0) {
      return -1;
    }

    totalScore += tokenBest;
  }

  return totalScore + (entry.priority ?? 0) * 0.25;
}

/**
 * Filters and ranks command palette entries by relevance while preserving
 * declaration/priority order when the search query is empty.
 */
export function filterAndRankCommands<T extends CommandPaletteEntry>(
  entries: readonly T[],
  query: string
): T[] {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) {
    return [...entries];
  }

  const scored: Array<{ entry: T; score: number; index: number }> = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const score = scoreCommandEntry(entry, query);
    if (score >= 0) {
      scored.push({ entry, score, index: i });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.index - b.index;
  });

  return scored.map((item) => item.entry);
}
