import type {
  SubtitleCleanupRule,
  SubtitleCleanupRuleKind,
  SubtitleEntry,
  SubtitleProject,
} from '../types/index.ts';

export interface SubtitleProjectContext {
  seriesKey: string;
  authorKey: string;
  displaySeries: string;
  displayAuthor: string;
}

export type CleanupCandidateReason =
  | 'learned_text'
  | 'learned_style'
  | 'learned_music'
  | 'learned_outro'
  | 'empty_line'
  | 'music_lyrics'
  | 'non_dialogue_style'
  | 'outro_time_jump';

export type CleanupCandidateScope = 'series' | 'author' | 'global' | 'builtin';

export interface CleanupCandidate {
  entryIndex: number;
  reason: CleanupCandidateReason;
  ruleKind: SubtitleCleanupRuleKind;
  pattern: string;
  scope: CleanupCandidateScope;
  detail?: string;
}

export interface CleanupSummaryCounts {
  music: number;
  empty: number;
  style: number;
  outro: number;
  learnedText: number;
}

export interface SubtitleCleanupAnalysis {
  context: SubtitleProjectContext;
  candidates: CleanupCandidate[];
  byRow: Map<number, CleanupCandidate>;
  summaryCounts: CleanupSummaryCounts;
}

export const MAX_LEARNED_CLEANUP_RULES = 300;

export const ASS_TAG_RE = /\{\\[^}]*\}/g;
export const HTML_TAG_RE = /<\/?(?:i|b|u|s|font(?:\s+[^>]*)?)>/gi;

export interface StripSubtitleTagsOptions {
  tagReplacement?: string;
  lineBreakReplacement?: string;
}

export function stripSubtitleTags(
  text: string,
  options: StripSubtitleTagsOptions = {}
): string {
  const { tagReplacement = '', lineBreakReplacement = '\n' } = options;
  return (text || '')
    .replace(ASS_TAG_RE, tagReplacement)
    .replace(HTML_TAG_RE, tagReplacement)
    .replace(/\\N|\\n/g, lineBreakReplacement);
}
const TECH_TAG_RE =
  /^(?:\d{3,4}p|4k|8k|10bit|8bit|hi10p|hevc|x265|x264|h\.?264|h\.?265|av1|aac|flac|opus|ac3|eac3|dts|web-?dl|webrip|bdrip|blu-?ray|remux|hdr|dv|multi|dual|sub|subs|raw|v\d+|en|eng|pl|pol|zh|chs|cht|jp|jpn|[0-9a-f]{8})$/i;

const NON_DIALOGUE_STYLE_TOKEN_RE =
  /^(?:op|ed|opening|ending|karaoke|kfx|credits?|staff|watermark|logo|disclaimer|romaji|kanji)$/i;

const DEFAULT_DIALOGUE_STYLES = new Set([
  '',
  'default',
  'main',
  'dialogue',
  'dialog',
  'normal',
  'base',
  'primary',
]);

const PROMO_CREDIT_RE =
  /(?:https?:\/\/|discord\.gg\/|t\.me\/|translated\s+by|subbed\s+by|subtitles?\s+by|typeset(?:ting)?\s+by|timed\s+by|encoded\s+by|tłumaczenie\s*:|korekta\s*:|korekcja\s*:|dopasowanie\s*:)/i;

export function normalizeCleanupText(text: string): string {
  return stripSubtitleTags(text, {
    tagReplacement: ' ',
    lineBreakReplacement: ' ',
  })
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function isMusicLyricLine(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return false;
  return trimmed.includes('♪') || trimmed.includes('♫');
}

export function isNonDialogueAssStyle(styleName: string): boolean {
  const trimmed = (styleName || '').trim();
  if (!trimmed) return false;
  if (DEFAULT_DIALOGUE_STYLES.has(trimmed.toLowerCase())) return false;
  const tokens = trimmed.split(/[\s_-]+/).filter(Boolean);
  return tokens.some((tok) => NON_DIALOGUE_STYLE_TOKEN_RE.test(tok));
}

export function isPromoOrCreditText(normalizedText: string): boolean {
  if (!normalizedText) return false;
  return PROMO_CREDIT_RE.test(normalizedText);
}

function splitPathParts(filePath: string): { fileNameNoExt: string; parentFolder: string } {
  const clean = (filePath || '').trim().replace(/\\/g, '/');
  if (!clean) return { fileNameNoExt: '', parentFolder: '' };
  const segments = clean.split('/').filter(Boolean);
  const rawFile = segments[segments.length - 1] || '';
  const fileNameNoExt = rawFile.replace(/\.[^.]+$/, '');
  const parentFolder = segments.length >= 2 ? segments[segments.length - 2] : '';
  return { fileNameNoExt, parentFolder };
}

function cleanSeriesTitleString(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/\bS\d{1,2}E\d{1,4}(?:v\d+)?\b/gi, ' ')
    .replace(/\b(?:ep|episode|odcinek|odc)\s*#?\d{1,4}(?:v\d+)?\b/gi, ' ')
    .replace(/第\s*\d{1,4}\s*[集话話期]/g, ' ')
    .replace(/\b(?:1080p|720p|2160p|480p|4k|hevc|x265|x264|av1|web-?dl|webrip|bdrip|bluray|aac|flac|10bit)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?:^|\s)[-–—#]*\s*\d{1,4}(?:v\d+)?\s*$/gi, ' ')
    .replace(/[\s\-–—]+$/g, '')
    .trim();
}

function parseAssHeaderMeta(headers: readonly string[]): {
  author: string;
  title: string;
} {
  let author = '';
  let title = '';
  for (const line of headers) {
    const trimmed = line.trim();
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = trimmed.slice(0, colonIdx).trim().toLowerCase();
    const val = trimmed.slice(colonIdx + 1).trim();
    if (!val) continue;
    const lowerVal = val.toLowerCase();
    if (
      lowerVal === 'none' ||
      lowerVal === '<unknown>' ||
      lowerVal === 'unknown' ||
      lowerVal === 'default'
    ) {
      continue;
    }
    if (
      !author &&
      (key === 'original translation' ||
        key === 'original script' ||
        key === 'original editing' ||
        key === 'original timing')
    ) {
      author = val;
    } else if (!title && key === 'title' && lowerVal !== 'default aegisub file') {
      title = val;
    }
  }
  return { author, title };
}

export function extractSubtitleProjectContext(
  project: Pick<SubtitleProject, 'source_file' | 'origin_video_file' | 'headers'>
): SubtitleProjectContext {
  const pathToUse = project.origin_video_file || project.source_file || '';
  const { fileNameNoExt, parentFolder } = splitPathParts(pathToUse);
  const assMeta = parseAssHeaderMeta(project.headers || []);

  // Extract candidate release group / author tags from [Tag] or (Tag)
  const tagMatches: string[] = [];
  const bracketRe = /\[([^\]]+)\]|\(([^)]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = bracketRe.exec(fileNameNoExt)) !== null) {
    const tag = (match[1] || match[2] || '').trim();
    if (!tag) continue;
    const parts = tag.split(/[\s,_|]+/).filter(Boolean);
    const hasNonTech = parts.some((p) => !TECH_TAG_RE.test(p));
    if (hasNonTech && !TECH_TAG_RE.test(tag)) {
      tagMatches.push(tag);
    }
  }

  const displayAuthor = assMeta.author || tagMatches[0] || '';
  const authorKey = displayAuthor.normalize('NFKC').trim().toLowerCase();

  let displaySeries = cleanSeriesTitleString(fileNameNoExt);
  if (!displaySeries || /^\d+$/.test(displaySeries)) {
    const cleanedTitle = cleanSeriesTitleString(assMeta.title);
    const cleanedFolder = cleanSeriesTitleString(parentFolder);
    displaySeries = cleanedTitle || cleanedFolder || fileNameNoExt;
  }
  const seriesKey = displaySeries.normalize('NFKC').trim().toLowerCase();

  return {
    seriesKey,
    authorKey,
    displaySeries,
    displayAuthor,
  };
}

/**
 * Detects trailing or segment-boundary subtitle blocks where timestamps suddenly jump backward
 * (e.g. 0:21:36 -> 0:01:13) for appended credits, empty slots, or short title/sign characters.
 */
export function detectOutroTimeJumpIndices(entries: readonly SubtitleEntry[]): Set<number> {
  const flagged = new Set<number>();
  if (entries.length < 20) return flagged;

  const tailStartIdx = Math.floor(entries.length * 0.7);
  let maxEndMs = 0;

  // Scan segment boundaries (even before 70% in multi-part/merged files) for huge >=3min backward resets
  // containing short sign/credit runs (<= 8 chars or empty)
  let i = 0;
  while (i < entries.length) {
    const entry = entries[i];
    if (entry.end_ms > maxEndMs) {
      maxEndMs = entry.end_ms;
      i++;
      continue;
    }

    const isTail = i >= tailStartIdx;
    const backwardDrop = maxEndMs - entry.start_ms;

    if (!isTail && maxEndMs >= 180_000 && backwardDrop >= 180_000) {
      // Collect contiguous short/empty sign block at this segment reset
      const runIndices: number[] = [];
      let nonEmptyShortCount = 0;
      let j = i;
      while (j < entries.length) {
        const cur = entries[j];
        if (cur.start_ms + 180_000 >= maxEndMs) break;
        const normLen = normalizeCleanupText(cur.original_text).length;
        if (normLen > 8) break;
        runIndices.push(cur.index);
        if (normLen > 0) nonEmptyShortCount++;
        j++;
      }
      if (nonEmptyShortCount >= 2) {
        for (const idx of runIndices) {
          flagged.add(idx);
        }
        // Reset segment maxEndMs after the sign block so a subsequent merged episode is tracked fresh
        maxEndMs = j < entries.length ? entries[j].end_ms : 0;
        i = j;
        continue;
      }
      // If a full second episode started here with normal dialogue (>8 chars), reset segment baseline
      maxEndMs = entry.end_ms;
      i++;
      continue;
    }

    if (isTail && maxEndMs >= 120_000 && backwardDrop > 60_000) {
      const tailJumpIndices: number[] = [];
      for (let k = i; k < entries.length; k++) {
        const cur = entries[k];
        if (cur.end_ms > maxEndMs) {
          maxEndMs = cur.end_ms;
          continue;
        }
        if (cur.start_ms + 60_000 < maxEndMs) {
          tailJumpIndices.push(cur.index);
        }
      }
      if (tailJumpIndices.length >= 2) {
        for (const idx of tailJumpIndices) {
          flagged.add(idx);
        }
      } else if (tailJumpIndices.length === 1) {
        const single = entries.find((e) => e.index === tailJumpIndices[0]);
        if (single && normalizeCleanupText(single.original_text).length <= 6) {
          flagged.add(single.index);
        }
      }
      break;
    }

    i++;
  }

  return flagged;
}

function buildMusicBlockIndices(entries: readonly SubtitleEntry[], minRunLength = 3): Set<number> {
  const result = new Set<number>();
  let run: number[] = [];

  const flushRun = () => {
    if (run.length >= minRunLength) {
      for (const idx of run) {
        result.add(idx);
      }
    }
    run = [];
  };

  for (const entry of entries) {
    if (isMusicLyricLine(entry.original_text)) {
      run.push(entry.index);
    } else {
      flushRun();
    }
  }
  flushRun();

  return result;
}

function ruleMatchesScope(
  rule: SubtitleCleanupRule,
  context: SubtitleProjectContext
): CleanupCandidateScope | null {
  if (rule.series_key) {
    if (context.seriesKey && rule.series_key === context.seriesKey) {
      return 'series';
    }
    return null;
  }
  if (rule.author_key) {
    if (context.authorKey && rule.author_key === context.authorKey) {
      return 'author';
    }
    return null;
  }
  return 'global';
}

function isRuleIgnoredForContext(
  rules: readonly SubtitleCleanupRule[],
  kind: SubtitleCleanupRuleKind,
  pattern: string,
  context: SubtitleProjectContext
): boolean {
  for (const rule of rules) {
    if (!rule.ignored) continue;
    if (rule.kind !== kind || rule.pattern !== pattern) continue;
    if (ruleMatchesScope(rule, context) !== null) {
      return true;
    }
  }
  return false;
}

function findBestMatchingRule(
  rules: readonly SubtitleCleanupRule[],
  kind: SubtitleCleanupRuleKind,
  pattern: string,
  context: SubtitleProjectContext,
  minHitsForScope: (scope: CleanupCandidateScope, pattern: string) => number
): { rule: SubtitleCleanupRule; scope: CleanupCandidateScope } | null {
  let best: { rule: SubtitleCleanupRule; scope: CleanupCandidateScope; rank: number } | null = null;
  const scopeRank: Record<CleanupCandidateScope, number> = {
    series: 3,
    author: 2,
    global: 1,
    builtin: 0,
  };

  for (const rule of rules) {
    if (rule.ignored) continue;
    if (rule.kind !== kind || rule.pattern !== pattern) continue;
    const scope = ruleMatchesScope(rule, context);
    if (!scope) continue;
    if (rule.hits < minHitsForScope(scope, pattern)) continue;

    const rank = scopeRank[scope] * 1000 + rule.hits;
    if (!best || rank > best.rank) {
      best = { rule, scope, rank };
    }
  }

  return best ? { rule: best.rule, scope: best.scope } : null;
}

export function analyzeSubtitleCleanup(
  project: Pick<SubtitleProject, 'source_file' | 'origin_video_file' | 'headers' | 'entries'>,
  rules: readonly SubtitleCleanupRule[],
  enabled = true
): SubtitleCleanupAnalysis {
  const context = extractSubtitleProjectContext(project);
  const candidates: CleanupCandidate[] = [];
  const byRow = new Map<number, CleanupCandidate>();
  const summaryCounts: CleanupSummaryCounts = {
    music: 0,
    empty: 0,
    style: 0,
    outro: 0,
    learnedText: 0,
  };

  if (!enabled || project.entries.length === 0) {
    return { context, candidates, byRow, summaryCounts };
  }

  const musicBlock3Indices = buildMusicBlockIndices(project.entries, 3);
  const musicBlock2Indices = buildMusicBlockIndices(project.entries, 2);
  const outroJumpIndices = detectOutroTimeJumpIndices(project.entries);
  const totalEntries = project.entries.length;
  const introEndPos = Math.floor(totalEntries * 0.18);
  const outroStartPos = Math.floor(totalEntries * 0.65);

  // Compute per-style frequency so dominant dialogue styles (>30% of non-empty lines) are never flagged
  const styleNonEmptyCounts = new Map<string, number>();
  let totalNonEmptyCount = 0;
  for (const entry of project.entries) {
    const hasText = Boolean(normalizeCleanupText(entry.original_text));
    if (!hasText) continue;
    totalNonEmptyCount += 1;
    const styleNorm = (entry.style_name || '').trim().toLowerCase();
    if (styleNorm && !DEFAULT_DIALOGUE_STYLES.has(styleNorm)) {
      styleNonEmptyCounts.set(styleNorm, (styleNonEmptyCounts.get(styleNorm) || 0) + 1);
    }
  }
  const isDominantStyle = (styleNorm: string): boolean => {
    if (totalNonEmptyCount < 15) return false;
    const count = styleNonEmptyCounts.get(styleNorm) || 0;
    return count / totalNonEmptyCount > 0.3;
  };

  const hasLearnedMusic = findBestMatchingRule(
    rules,
    'music_lyrics',
    'music_lyrics',
    context,
    () => 1
  );
  const musicIgnored = isRuleIgnoredForContext(rules, 'music_lyrics', 'music_lyrics', context);

  const hasLearnedOutro = findBestMatchingRule(
    rules,
    'outro_time_jump',
    'outro_time_jump',
    context,
    () => 1
  );
  const outroIgnored = isRuleIgnoredForContext(rules, 'outro_time_jump', 'outro_time_jump', context);
  const emptyIgnored = isRuleIgnoredForContext(rules, 'empty_line', 'empty_line', context);

  for (let pos = 0; pos < project.entries.length; pos++) {
    const entry = project.entries[pos];
    const rawOrig = entry.original_text || '';
    const norm = normalizeCleanupText(rawOrig);
    let candidate: CleanupCandidate | null = null;
    const isEdgeSection = totalEntries < 20 || pos < introEndPos || pos >= outroStartPos;

    // 1. Empty / whitespace-only line
    if (!norm) {
      if (!emptyIgnored) {
        candidate = {
          entryIndex: entry.index,
          reason: 'empty_line',
          ruleKind: 'empty_line',
          pattern: 'empty_line',
          scope: 'builtin',
        };
        summaryCounts.empty += 1;
      }
    }

    // 2. Non-dialogue ASS style — only in intro/outro zones and never for dominant (>30%) styles
    if (!candidate && isEdgeSection && entry.style_name) {
      const styleNorm = entry.style_name.trim().toLowerCase();
      if (
        !DEFAULT_DIALOGUE_STYLES.has(styleNorm) &&
        !isDominantStyle(styleNorm) &&
        !isRuleIgnoredForContext(rules, 'style_name', styleNorm, context)
      ) {
        const learnedStyle = findBestMatchingRule(
          rules,
          'style_name',
          styleNorm,
          context,
          (scope) => (scope === 'global' ? 2 : 1)
        );
        if (learnedStyle) {
          candidate = {
            entryIndex: entry.index,
            reason: 'learned_style',
            ruleKind: 'style_name',
            pattern: styleNorm,
            scope: learnedStyle.scope,
            detail: entry.style_name,
          };
          summaryCounts.style += 1;
        } else if (isNonDialogueAssStyle(entry.style_name)) {
          candidate = {
            entryIndex: entry.index,
            reason: 'non_dialogue_style',
            ruleKind: 'style_name',
            pattern: styleNorm,
            scope: 'builtin',
            detail: entry.style_name,
          };
          summaryCounts.style += 1;
        }
      }
    }

    // 3. Music / OP / ED lyrics (♪ / ♫):
    //    - Any contiguous >=3-line ♪ block is always song lyrics (works even in merged multi-part files)
    //    - Learned music rules also catch 2-line blocks or single ♪ lines in intro/outro zones
    if (!candidate && !musicIgnored && isMusicLyricLine(rawOrig)) {
      if (musicBlock3Indices.has(entry.index)) {
        candidate = {
          entryIndex: entry.index,
          reason: hasLearnedMusic ? 'learned_music' : 'music_lyrics',
          ruleKind: 'music_lyrics',
          pattern: 'music_lyrics',
          scope: hasLearnedMusic ? hasLearnedMusic.scope : 'builtin',
        };
        summaryCounts.music += 1;
      } else if (hasLearnedMusic && (musicBlock2Indices.has(entry.index) || isEdgeSection)) {
        candidate = {
          entryIndex: entry.index,
          reason: 'learned_music',
          ruleKind: 'music_lyrics',
          pattern: 'music_lyrics',
          scope: hasLearnedMusic.scope,
        };
        summaryCounts.music += 1;
      }
    }

    // 4. Trailing / segment-boundary timestamp-jump block (credits / short title signs)
    if (!candidate && !outroIgnored && outroJumpIndices.has(entry.index)) {
      candidate = {
        entryIndex: entry.index,
        reason: hasLearnedOutro ? 'learned_outro' : 'outro_time_jump',
        ruleKind: 'outro_time_jump',
        pattern: 'outro_time_jump',
        scope: hasLearnedOutro ? hasLearnedOutro.scope : 'builtin',
      };
      summaryCounts.outro += 1;
    }

    // 5. Learned recurring exact text (promos/credits anywhere; short signs/text only in intro/outro)
    if (!candidate && norm && !isRuleIgnoredForContext(rules, 'exact_text', norm, context)) {
      const isPromo = isPromoOrCreditText(norm);
      if (isPromo || isEdgeSection) {
        const learnedText = findBestMatchingRule(
          rules,
          'exact_text',
          norm,
          context,
          (scope, pattern) => {
            if (isPromoOrCreditText(pattern)) return 1;
            if (scope === 'series' && pattern.length <= 6) return 1;
            if (scope === 'series' || scope === 'author') return 2;
            return 2;
          }
        );
        if (learnedText) {
          candidate = {
            entryIndex: entry.index,
            reason: 'learned_text',
            ruleKind: 'exact_text',
            pattern: norm,
            scope: learnedText.scope,
            detail: rawOrig.trim(),
          };
          summaryCounts.learnedText += 1;
        }
      }
    }

    if (candidate) {
      candidates.push(candidate);
      byRow.set(entry.index, candidate);
    }
  }

  return { context, candidates, byRow, summaryCounts };
}

function makeRuleId(
  kind: SubtitleCleanupRuleKind,
  pattern: string,
  seriesKey?: string | null,
  authorKey?: string | null
): string {
  return `${kind}::${seriesKey || ''}::${authorKey || ''}::${pattern}`;
}

function upsertCleanupRule(
  map: Map<string, SubtitleCleanupRule>,
  params: {
    kind: SubtitleCleanupRuleKind;
    pattern: string;
    seriesKey?: string;
    authorKey?: string;
    now: number;
  }
): void {
  const id = makeRuleId(params.kind, params.pattern, params.seriesKey, params.authorKey);
  const existing = map.get(id);
  if (existing) {
    if (existing.ignored) return; // Respect user's explicit suppression
    map.set(id, {
      ...existing,
      hits: existing.hits + 1,
      updated_at: params.now,
    });
  } else {
    map.set(id, {
      id,
      kind: params.kind,
      pattern: params.pattern,
      series_key: params.seriesKey || null,
      author_key: params.authorKey || null,
      hits: 1,
      ignored: false,
      updated_at: params.now,
    });
  }
}

export function capCleanupRules(rules: readonly SubtitleCleanupRule[]): SubtitleCleanupRule[] {
  if (rules.length <= MAX_LEARNED_CLEANUP_RULES) return [...rules];
  const ignored = rules.filter((r) => r.ignored);
  const active = rules
    .filter((r) => !r.ignored)
    .sort((a, b) => {
      if (b.hits !== a.hits) return b.hits - a.hits;
      return b.updated_at - a.updated_at;
    });
  const keepCount = Math.max(0, MAX_LEARNED_CLEANUP_RULES - ignored.length);
  return [...ignored.slice(0, MAX_LEARNED_CLEANUP_RULES), ...active.slice(0, keepCount)];
}

/**
 * Learns cleanup rules from a batch of subtitle entries deleted by the user.
 */
export function learnCleanupRulesFromDeletion(
  project: Pick<SubtitleProject, 'source_file' | 'origin_video_file' | 'headers' | 'entries'>,
  deletedEntries: readonly SubtitleEntry[],
  existingRules: readonly SubtitleCleanupRule[],
  now = Date.now()
): { updatedRules: SubtitleCleanupRule[]; learnedNewCount: number } {
  if (deletedEntries.length === 0) {
    return { updatedRules: [...existingRules], learnedNewCount: 0 };
  }

  const context = extractSubtitleProjectContext(project);
  const map = new Map<string, SubtitleCleanupRule>();
  for (const rule of existingRules) {
    map.set(rule.id, rule);
  }
  const initialSize = map.size;

  const upsertWithScopes = (kind: SubtitleCleanupRuleKind, pattern: string, includeGlobal: boolean) => {
    if (context.seriesKey) {
      upsertCleanupRule(map, { kind, pattern, seriesKey: context.seriesKey, now });
    }
    if (context.authorKey) {
      upsertCleanupRule(map, { kind, pattern, authorKey: context.authorKey, now });
    }
    if (includeGlobal || (!context.seriesKey && !context.authorKey)) {
      upsertCleanupRule(map, { kind, pattern, now });
    }
  };

  // 1. Empty lines
  if (deletedEntries.some((e) => !normalizeCleanupText(e.original_text))) {
    upsertCleanupRule(map, { kind: 'empty_line', pattern: 'empty_line', now });
  }

  // 2. Music lyrics (♪ / ♫)
  const deletedMusicCount = deletedEntries.filter((e) => isMusicLyricLine(e.original_text)).length;
  const learnedMusic = deletedMusicCount >= 2 || (deletedMusicCount === 1 && deletedEntries.length === 1);
  if (learnedMusic) {
    upsertWithScopes('music_lyrics', 'music_lyrics', deletedMusicCount >= 3);
  }

  // 3. ASS style_name analysis — never learn dominant (>30%) styles or mid-episode styles
  const totalEntries = project.entries.length;
  const introEndPos = Math.floor(totalEntries * 0.18);
  const outroStartPos = Math.floor(totalEntries * 0.65);
  const posByEntryIndex = new Map<number, number>();
  let totalNonEmptyCount = 0;

  const totalByStyle = new Map<string, number>();
  for (let pos = 0; pos < totalEntries; pos++) {
    const entry = project.entries[pos];
    posByEntryIndex.set(entry.index, pos);
    if (normalizeCleanupText(entry.original_text)) {
      totalNonEmptyCount += 1;
    }
    const s = (entry.style_name || '').trim().toLowerCase();
    if (!s || DEFAULT_DIALOGUE_STYLES.has(s)) continue;
    totalByStyle.set(s, (totalByStyle.get(s) || 0) + 1);
  }
  const deletedByStyle = new Map<string, number>();
  const deletedEdgeByStyle = new Map<string, number>();
  for (const entry of deletedEntries) {
    const s = (entry.style_name || '').trim().toLowerCase();
    if (!s || DEFAULT_DIALOGUE_STYLES.has(s)) continue;
    deletedByStyle.set(s, (deletedByStyle.get(s) || 0) + 1);
    const pos = posByEntryIndex.get(entry.index) ?? 0;
    if (totalEntries < 20 || pos < introEndPos || pos >= outroStartPos) {
      deletedEdgeByStyle.set(s, (deletedEdgeByStyle.get(s) || 0) + 1);
    }
  }
  const learnedStyles = new Set<string>();
  for (const [styleNorm, delCount] of deletedByStyle.entries()) {
    const totalCount = totalByStyle.get(styleNorm) || delCount;
    const isDominant = totalNonEmptyCount >= 15 && totalCount / totalNonEmptyCount > 0.3;
    const edgeDelCount = deletedEdgeByStyle.get(styleNorm) || 0;
    const mostlyEdge = edgeDelCount / delCount >= 0.8;
    if (!isDominant && mostlyEdge && delCount >= 2 && delCount / totalCount >= 0.8) {
      learnedStyles.add(styleNorm);
      upsertWithScopes('style_name', styleNorm, isNonDialogueAssStyle(styleNorm));
    }
  }

  // 4. Outro backward timestamp jump
  const outroJumpIndices = detectOutroTimeJumpIndices(project.entries);
  const deletedOutroCount = deletedEntries.filter((e) => outroJumpIndices.has(e.index)).length;
  if (deletedOutroCount >= 2 || (deletedOutroCount === 1 && outroJumpIndices.size === 1)) {
    upsertWithScopes('outro_time_jump', 'outro_time_jump', false);
  }

  // 5. Exact text patterns (credits, watermarks, repeated signs, or small manual deletions)
  const deletedTextFreq = new Map<string, number>();
  for (const entry of deletedEntries) {
    const norm = normalizeCleanupText(entry.original_text);
    if (!norm) continue;
    deletedTextFreq.set(norm, (deletedTextFreq.get(norm) || 0) + 1);
  }

  for (const entry of deletedEntries) {
    const norm = normalizeCleanupText(entry.original_text);
    if (!norm) continue;
    if (isMusicLyricLine(entry.original_text) && learnedMusic) continue;
    const styleNorm = (entry.style_name || '').trim().toLowerCase();
    if (styleNorm && learnedStyles.has(styleNorm)) continue;

    const freq = deletedTextFreq.get(norm) || 1;
    const isPromo = isPromoOrCreditText(norm);
    const isShortSign = norm.length <= 6;

    if (isPromo || freq >= 2 || isShortSign) {
      upsertWithScopes('exact_text', norm, isPromo);
    }
  }

  const updatedRules = capCleanupRules(Array.from(map.values()));
  const learnedNewCount = Math.max(0, updatedRules.length - initialSize);
  return { updatedRules, learnedNewCount };
}

/**
 * Marks a suggested cleanup pattern as ignored for the current series (or globally if no series key)
 * so the user won't see false-positive highlights for it again.
 */
export function ignoreCleanupCandidate(
  candidate: CleanupCandidate,
  context: SubtitleProjectContext,
  existingRules: readonly SubtitleCleanupRule[],
  now = Date.now()
): SubtitleCleanupRule[] {
  const map = new Map<string, SubtitleCleanupRule>();
  for (const rule of existingRules) {
    map.set(rule.id, rule);
  }

  const seriesKey =
    candidate.scope === 'series' || (candidate.scope === 'builtin' && context.seriesKey)
      ? context.seriesKey
      : undefined;
  const authorKey = candidate.scope === 'author' ? context.authorKey : undefined;

  const id = makeRuleId(candidate.ruleKind, candidate.pattern, seriesKey, authorKey);
  const existing = map.get(id);
  map.set(id, {
    id,
    kind: candidate.ruleKind,
    pattern: candidate.pattern,
    series_key: seriesKey || null,
    author_key: authorKey || null,
    hits: existing?.hits ?? 1,
    ignored: true,
    updated_at: now,
  });

  // If suppressing a built-in rule for a series, also ensure any matching series rule is marked ignored
  for (const [key, rule] of map.entries()) {
    if (
      rule.kind === candidate.ruleKind &&
      rule.pattern === candidate.pattern &&
      ((seriesKey && rule.series_key === seriesKey) ||
        (!seriesKey && !rule.series_key && !rule.author_key))
    ) {
      map.set(key, { ...rule, ignored: true, updated_at: now });
    }
  }

  return capCleanupRules(Array.from(map.values()));
}
