import type { GlossaryEntry, TextCleanupRule } from '../types/index.ts';
import {
  applyGlossaryPostProcess,
  applyGlossaryPreProcess,
  restoreGlossaryPlaceholders,
} from './glossary.ts';
import { applyTextCleanupRules } from './textCleanupRules.ts';
import { isLlmTranslatorProvider } from './translationResilience.ts';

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

export interface ConfiguredTranslationOptions {
  text: string;
  preparedText?: string;
  sourceLang: string;
  targetLang: string;
  provider: string;
  glossaryEnabled: boolean;
  glossaryEntries?: readonly GlossaryEntry[];
  cleanupEnabled: boolean;
  cleanupRules?: readonly TextCleanupRule[];
  isLlmProvider?: boolean;
  translateFn: (
    payloadText: string,
    sourceLang: string,
    targetLang: string,
    provider: string
  ) => Promise<string>;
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

/**
 * Executes the full single-text translation pipeline:
 * 1. `pre` cleanup rules (unless `preparedText` is already provided),
 * 2. Glossary placeholder shielding for non-LLM providers,
 * 3. Provider translation via `translateFn`,
 * 4. Glossary placeholder restoration,
 * 5. Post-translation glossary enforcement and `post` cleanup rules.
 */
export async function executeConfiguredTranslation(
  options: ConfiguredTranslationOptions
): Promise<string> {
  const preparedText =
    options.preparedText ??
    prepareTextForTranslation(options.text, {
      cleanupEnabled: options.cleanupEnabled,
      cleanupRules: options.cleanupRules,
    });

  const isLlm = options.isLlmProvider ?? isLlmTranslatorProvider(options.provider);
  const preProcessed =
    options.glossaryEnabled && !isLlm
      ? applyGlossaryPreProcess(preparedText, options.glossaryEntries, {
          sourceLang: options.sourceLang,
          targetLang: options.targetLang,
        })
      : null;
  const payloadText = preProcessed ? preProcessed.shieldedText : preparedText;

  const rawTranslated = await options.translateFn(
    payloadText,
    options.sourceLang,
    options.targetLang,
    options.provider
  );

  const restored = preProcessed
    ? restoreGlossaryPlaceholders(rawTranslated, preProcessed.tokenMap)
    : rawTranslated;

  return finalizeTranslatedText(restored, {
    sourceLang: options.sourceLang,
    targetLang: options.targetLang,
    glossaryEnabled: options.glossaryEnabled,
    glossaryEntries: options.glossaryEntries,
    cleanupEnabled: options.cleanupEnabled,
    cleanupRules: options.cleanupRules,
  });
}
