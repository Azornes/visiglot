import type { TextCleanupRule, TextCleanupStage } from '../types/index.ts';
import { generateStableId } from './persistentStore.ts';

export interface CleanupRuleValidation {
  valid: boolean;
  error?: string;
}

export interface CleanupApplyResult {
  text: string;
  appliedCount: number;
  matchedRuleIds: string[];
}

export interface CleanupRuleDraft {
  name?: string;
  stage: TextCleanupStage;
  pattern: string;
  replacement: string;
  is_regex?: boolean;
  case_sensitive?: boolean;
  enabled?: boolean;
}

export interface CleanupPresetSpec {
  id: string;
  labelKey: string;
  stage: TextCleanupStage;
  pattern: string;
  replacement: string;
  is_regex: boolean;
  case_sensitive: boolean;
}

export const BUILT_IN_CLEANUP_PRESETS: readonly CleanupPresetSpec[] = [
  {
    id: 'strip_rich_tags',
    labelKey: 'settings.cleanupPresetRichTags',
    stage: 'pre',
    pattern: '<\\/?(?:color|size|b|i|u|sprite|ruby|rt|font)[^>]*>',
    replacement: '',
    is_regex: true,
    case_sensitive: false,
  },
  {
    id: 'strip_button_prompts',
    labelKey: 'settings.cleanupPresetButtonPrompts',
    stage: 'pre',
    pattern: '\\[(?:A|B|X|Y|LB|RB|LT|RT|L1|R1|L2|R2|LS|RS|START|SELECT)\\]\\s*',
    replacement: '',
    is_regex: true,
    case_sensitive: false,
  },
  {
    id: 'collapse_spaces',
    labelKey: 'settings.cleanupPresetCollapseSpaces',
    stage: 'pre',
    pattern: '[ \\t]{2,}',
    replacement: ' ',
    is_regex: true,
    case_sensitive: false,
  },
  {
    id: 'normalize_quotes',
    labelKey: 'settings.cleanupPresetNormalizeQuotes',
    stage: 'post',
    pattern: '[“”„«»]',
    replacement: '"',
    is_regex: true,
    case_sensitive: false,
  },
];

function escapeRegexLiteral(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Validates a plain or regex cleanup pattern without throwing.
 */
export function validateCleanupPattern(pattern: string, isRegex: boolean): CleanupRuleValidation {
  if (!pattern || pattern.length === 0) {
    return { valid: false, error: 'Pattern cannot be empty' };
  }
  if (!isRegex) {
    return { valid: true };
  }
  try {
    new RegExp(pattern, 'g');
    return { valid: true };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Creates a normalized TextCleanupRule with a stable unique ID.
 */
export function createTextCleanupRule(draft: CleanupRuleDraft): TextCleanupRule {
  return {
    id: generateStableId('cleanup'),
    name: (draft.name || '').trim(),
    stage: draft.stage === 'post' ? 'post' : 'pre',
    pattern: draft.pattern,
    replacement: draft.replacement ?? '',
    is_regex: Boolean(draft.is_regex),
    case_sensitive: Boolean(draft.case_sensitive),
    enabled: draft.enabled ?? true,
  };
}

/**
 * Applies enabled cleanup rules for a given pipeline stage ('pre' or 'post') in order.
 * Invalid regexes are skipped safely so translation never crashes.
 */
export function applyTextCleanupRules(
  inputText: string,
  rules: readonly TextCleanupRule[] | undefined,
  stage: TextCleanupStage,
  enabled = true
): CleanupApplyResult {
  if (!enabled || !inputText || !rules || rules.length === 0) {
    return { text: inputText, appliedCount: 0, matchedRuleIds: [] };
  }

  let current = inputText;
  let appliedCount = 0;
  const matchedRuleIds: string[] = [];

  for (const rule of rules) {
    if (!rule || !rule.enabled || rule.stage !== stage || !rule.pattern) {
      continue;
    }

    const flags = rule.case_sensitive ? 'g' : 'gi';
    let matcher: RegExp;
    try {
      const source = rule.is_regex ? rule.pattern : escapeRegexLiteral(rule.pattern);
      matcher = new RegExp(source, flags);
    } catch {
      continue;
    }

    const next = rule.is_regex
      ? current.replace(matcher, rule.replacement ?? '')
      : current.replace(matcher, () => rule.replacement ?? '');

    if (next !== current) {
      current = next;
      appliedCount += 1;
      matchedRuleIds.push(rule.id);
    }
  }

  return { text: current, appliedCount, matchedRuleIds };
}

/**
 * Produces a lightweight deterministic fingerprint for active cleanup rules so
 * Translation Memory invalidates cached entries whenever cleanup rules change.
 */
export function computeCleanupRulesFingerprint(
  enabled: boolean,
  rules: readonly TextCleanupRule[] | undefined
): string {
  if (!enabled || !rules || rules.length === 0) return 'cleanup:off';
  const active = rules
    .filter((r) => r.enabled && r.pattern)
    .map(
      (r) =>
        `${r.stage}:${r.is_regex ? 're' : 'txt'}:${r.case_sensitive ? 'cs' : 'ci'}:${r.pattern}=>${r.replacement}`
    );
  if (active.length === 0) return 'cleanup:off';
  return `cleanup:${active.join('|')}`;
}
