import test from 'node:test';
import assert from 'node:assert/strict';
import type { GlossaryEntry, TextCleanupRule } from '../types/index.ts';
import {
  prepareTextForTranslation,
  finalizeTranslatedText,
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
