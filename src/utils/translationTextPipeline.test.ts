import test from 'node:test';
import assert from 'node:assert/strict';
import type { GlossaryEntry, TextCleanupRule } from '../types/index.ts';
import {
  applyGlossaryPreProcess,
  restoreGlossaryPlaceholders,
} from './glossary.ts';
import { isLlmTranslatorProvider } from './translationResilience.ts';
import {
  prepareTextForTranslation,
  finalizeTranslatedText,
  executeConfiguredTranslation,
  splitNonEmptyLines,
  resolveLineTranslation,
} from './translationTextPipeline.ts';

test('prepareTextForTranslation applies enabled pre-cleanup rules and falls back to raw text when emptied', () => {
  const rules: TextCleanupRule[] = [
    {
      id: 'strip-tags',
      name: 'Strip XML tags',
      pattern: '<[^>]+>',
      replacement: '',
      is_regex: true,
      case_sensitive: false,
      stage: 'pre',
      enabled: true,
    },
    {
      id: 'post-only',
      name: 'Post only',
      pattern: 'Hero',
      replacement: 'POST',
      is_regex: false,
      case_sensitive: false,
      stage: 'post',
      enabled: true,
    },
  ];

  // Normal pre-cleanup strips tags while ignoring post-stage rules
  assert.equal(
    prepareTextForTranslation('<b>Hero</b>', { cleanupEnabled: true, cleanupRules: rules }),
    'Hero'
  );

  // Disabled cleanup leaves text untouched
  assert.equal(
    prepareTextForTranslation('<b>Hero</b>', { cleanupEnabled: false, cleanupRules: rules }),
    '<b>Hero</b>'
  );

  // If pre-cleanup removes all non-whitespace text, fall back to original raw text
  assert.equal(
    prepareTextForTranslation('<b>   </b>', { cleanupEnabled: true, cleanupRules: rules }),
    '<b>   </b>'
  );
});

test('finalizeTranslatedText runs glossary post-processing before post-cleanup rules', () => {
  const glossaryEntries: GlossaryEntry[] = [
    {
      id: 'g1',
      source: 'Qi',
      target: 'Energia Qi!!!',
      enabled: true,
      source_lang: 'en',
      target_lang: 'pl',
    },
  ];
  const cleanupRules: TextCleanupRule[] = [
    {
      id: 'collapse-bangs',
      name: 'Collapse exclamation marks',
      pattern: '!{2,}',
      replacement: '!',
      is_regex: true,
      case_sensitive: false,
      stage: 'post',
      enabled: true,
    },
  ];

  // Glossary inserts "Energia Qi!!!" and post-cleanup then collapses "!!!" -> "!"
  const result = finalizeTranslatedText('Zebrano Qi', {
    sourceLang: 'en',
    targetLang: 'pl',
    glossaryEnabled: true,
    glossaryEntries,
    cleanupEnabled: true,
    cleanupRules,
  });
  assert.equal(result, 'Zebrano Energia Qi!');

  // With glossary disabled, only post-cleanup runs
  const cleanupOnly = finalizeTranslatedText('Zebrano Qi!!!', {
    sourceLang: 'en',
    targetLang: 'pl',
    glossaryEnabled: false,
    glossaryEntries,
    cleanupEnabled: true,
    cleanupRules,
  });
  assert.equal(cleanupOnly, 'Zebrano Qi!');

  // With both disabled, text is returned verbatim
  const verbatim = finalizeTranslatedText('Zebrano Qi!!!', {
    sourceLang: 'en',
    targetLang: 'pl',
    glossaryEnabled: false,
    glossaryEntries,
    cleanupEnabled: false,
    cleanupRules,
  });
  assert.equal(verbatim, 'Zebrano Qi!!!');
});

test('single-text translation pipeline shields glossary for non-LLM providers and skips shielding for LLM providers', () => {
  const glossaryEntries: GlossaryEntry[] = [
    {
      id: 'g-qi',
      source: 'Spirit Qi',
      target: 'Duchowa Qi',
      enabled: true,
      source_lang: 'en',
      target_lang: 'pl',
    },
  ];
  const cleanupRules: TextCleanupRule[] = [
    {
      id: 'pre-tag',
      name: 'Pre tag',
      pattern: '<[^>]+>',
      replacement: '',
      is_regex: true,
      case_sensitive: false,
      stage: 'pre',
      enabled: true,
    },
    {
      id: 'post-bangs',
      name: 'Post bangs',
      pattern: '!{2,}',
      replacement: '!',
      is_regex: true,
      case_sensitive: false,
      stage: 'post',
      enabled: true,
    },
  ];

  // Non-LLM flow (GoogleFree)
  const prepared = prepareTextForTranslation('<b>Collect Spirit Qi!!</b>', {
    cleanupEnabled: true,
    cleanupRules,
  });
  assert.equal(prepared, 'Collect Spirit Qi!!');
  assert.equal(isLlmTranslatorProvider('GoogleFree'), false);
  const preMt = applyGlossaryPreProcess(prepared, glossaryEntries, {
    sourceLang: 'en',
    targetLang: 'pl',
  });
  assert.equal(preMt.shieldedText, 'Collect [[VG0]]!!');
  const mtTranslated = preMt.shieldedText.replace('Collect', 'Zbierz');
  const restoredMt = restoreGlossaryPlaceholders(mtTranslated, preMt.tokenMap);
  const finalMt = finalizeTranslatedText(restoredMt, {
    sourceLang: 'en',
    targetLang: 'pl',
    glossaryEnabled: true,
    glossaryEntries,
    cleanupEnabled: true,
    cleanupRules,
  });
  assert.equal(finalMt, 'Zbierz Duchowa Qi!');

  // LLM flow (OpenAI) skips placeholder shielding
  assert.equal(isLlmTranslatorProvider('OpenAI'), true);
  const llmFinal = finalizeTranslatedText('Zbierz Spirit Qi!!', {
    sourceLang: 'en',
    targetLang: 'pl',
    glossaryEnabled: true,
    glossaryEntries,
    cleanupEnabled: true,
    cleanupRules,
  });
  assert.equal(llmFinal, 'Zbierz Duchowa Qi!');
});

test('executeConfiguredTranslation unifies pre-cleanup, glossary shielding/restore, and post-cleanup', async () => {
  const glossaryEntries: GlossaryEntry[] = [
    {
      id: 'g-qi',
      source: 'Spirit Qi',
      target: 'Duchowa Qi',
      enabled: true,
      source_lang: 'en',
      target_lang: 'pl',
    },
  ];
  const cleanupRules: TextCleanupRule[] = [
    {
      id: 'pre-tag',
      name: 'Pre tag',
      pattern: '<[^>]+>',
      replacement: '',
      is_regex: true,
      case_sensitive: false,
      stage: 'pre',
      enabled: true,
    },
    {
      id: 'post-bangs',
      name: 'Post bangs',
      pattern: '!{2,}',
      replacement: '!',
      is_regex: true,
      case_sensitive: false,
      stage: 'post',
      enabled: true,
    },
  ];

  let mtPayload = '';
  const mtResult = await executeConfiguredTranslation({
    text: '<b>Collect Spirit Qi!!</b>',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'GoogleFree',
    glossaryEnabled: true,
    glossaryEntries,
    cleanupEnabled: true,
    cleanupRules,
    translateFn: async (payloadText) => {
      mtPayload = payloadText;
      return payloadText.replace('Collect', 'Zbierz');
    },
  });
  assert.equal(mtPayload, 'Collect [[VG0]]!!');
  assert.equal(mtResult, 'Zbierz Duchowa Qi!');

  let llmPayload = '';
  const llmResult = await executeConfiguredTranslation({
    text: '<b>Collect Spirit Qi!!</b>',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'OpenAI',
    glossaryEnabled: true,
    glossaryEntries,
    cleanupEnabled: true,
    cleanupRules,
    translateFn: async (payloadText) => {
      llmPayload = payloadText;
      return 'Zbierz Spirit Qi!!';
    },
  });
  assert.equal(llmPayload, 'Collect Spirit Qi!!');
  assert.equal(llmResult, 'Zbierz Duchowa Qi!');
});

test('splitNonEmptyLines and resolveLineTranslation handle single-line, multi-line, edited override, and fallbacks', () => {
  assert.deepEqual(splitNonEmptyLines(''), []);
  assert.deepEqual(splitNonEmptyLines('  Alpha \r\n\n Beta  \n'), ['Alpha', 'Beta']);

  // Single line in HUD mode preserves empty full text
  const singleLine = { text: 'Original', translated_text: '' };
  assert.equal(
    resolveLineTranslation(singleLine, 0, 1, '', [], { singleLineUsesFullText: true }),
    ''
  );
  assert.equal(
    resolveLineTranslation(singleLine, 0, 1, 'Translated single', ['Translated single'], {
      singleLineUsesFullText: true,
    }),
    'Translated single'
  );

  // Batch modal preferEditedText=true prefers split line over existing translated_text
  const lineWithOld = { text: 'Src1', translated_text: 'Old1' };
  const edited = splitNonEmptyLines('New1\nNew2');
  assert.equal(
    resolveLineTranslation(lineWithOld, 0, 2, 'New1\nNew2', edited, {
      preferSplitOverLineField: true,
    }),
    'New1'
  );

  // When preferSplitOverLineField is false, existing translated_text takes priority
  assert.equal(
    resolveLineTranslation(lineWithOld, 0, 2, 'New1\nNew2', edited),
    'Old1'
  );

  // Missing split index falls back to line.text
  assert.equal(
    resolveLineTranslation({ text: 'Src3' }, 2, 3, 'New1\nNew2', edited),
    'Src3'
  );
});
