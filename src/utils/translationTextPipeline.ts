import type { GlossaryEntry, TextCleanupRule } from '../types/index.ts';
import { applyGlossaryPostProcess } from './glossary.ts';
import { applyTextCleanupRules } from './textCleanupRules.ts';

export interface TranslationPreProcessOptions {
  cleanupEnabled: boolean;
  cleanupRules?: readonly TextCleanupRule[];
}

export interface TranslationPostProcessOptions {
  sourceLang: string;
  targetLang: string;
  glossaryEnabled: boolean;
  glossaryEntries?: readonly GlossaryEntry[];
  cleanupEnabled: boolean;
  cleanupRules?: readonly TextCleanupRule[];
}

/**
 * Runs enabled `pre` cleanup rules on source text before translation,
 * falling back to the original raw text if cleanup removes everything.
 */
export function prepareTextForTranslation(
  rawText: string,
  options: TranslationPreProcessOptions
): string {
  const preCleanedCandidate = applyTextCleanupRules(
    rawText,
    options.cleanupRules,
    'pre',
    options.cleanupEnabled
  ).text;
  return preCleanedCandidate.trim() ? preCleanedCandidate : rawText;
}

/**
 * Applies post-translation transformations in canonical order:
 * 1. Glossary post-processing (when enabled),
 * 2. `post` text cleanup rules (when enabled).
 */
export function finalizeTranslatedText(
  rawTranslatedText: string,
  options: TranslationPostProcessOptions
): string {
  const afterGlossary = options.glossaryEnabled
    ? applyGlossaryPostProcess(rawTranslatedText, options.glossaryEntries || [], {
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
      }).text
    : rawTranslatedText;

  return applyTextCleanupRules(
    afterGlossary,
    options.cleanupRules,
    'post',
    options.cleanupEnabled
  ).text;
}
