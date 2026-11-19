import type { GlossaryEntry } from '../../types/index.ts';
import { buildGlossaryPromptInstruction } from '../../utils/glossary.ts';

export type ChatContentSegment =
  | { kind: 'code-block'; lang: string; code: string }
  | { kind: 'inline-code'; code: string }
  | { kind: 'text'; text: string };

/**
 * Splits a chat message into fenced code blocks, inline code spans, and plain text segments.
 */
export function parseChatMessageSegments(content: string): ChatContentSegment[] {
  if (!content) return [];
  if (!content.includes('`')) {
    return [{ kind: 'text', text: content }];
  }

  const segments: ChatContentSegment[] = [];
  const blockParts = content.split(/(```[\s\S]*?```)/g);

  for (const part of blockParts) {
    if (!part) continue;
    if (part.startsWith('```') && part.endsWith('```') && part.length >= 6) {
      const inner = part.slice(3, -3);
      const firstLineBreak = inner.indexOf('\n');
      if (firstLineBreak !== -1) {
        segments.push({
          kind: 'code-block',
          lang: inner.slice(0, firstLineBreak).trim(),
          code: inner.slice(firstLineBreak + 1),
        });
      } else {
        segments.push({
          kind: 'code-block',
          lang: '',
          code: inner,
        });
      }
      continue;
    }

    const inlineParts = part.split(/(`[^`\n]+`)/g);
    for (const inline of inlineParts) {
      if (!inline) continue;
      if (inline.startsWith('`') && inline.endsWith('`') && inline.length > 2) {
        segments.push({ kind: 'inline-code', code: inline.slice(1, -1) });
      } else {
        segments.push({ kind: 'text', text: inline });
      }
    }
  }

  return segments;
}

/**
 * Resolves the effective translation/LLM provider ID for a chat channel.
 */
export function resolveChatProvider(channelProvider: string, activeTranslationProvider: string): string {
  if (channelProvider === 'CustomLLM' && activeTranslationProvider !== 'CustomLLM') {
    return 'CustomLLM';
  }
  return channelProvider;
}

/**
 * Appends relevant glossary terminology instructions to a user chat prompt when glossary is enabled.
 */
export function buildGlossaryEnrichedChatPrompt(
  prompt: string,
  glossaryEnabled: boolean | undefined,
  glossaryEntries: readonly GlossaryEntry[] | undefined,
  sourceLang?: string,
  targetLang?: string
): string {
  if (!glossaryEnabled || !glossaryEntries || glossaryEntries.length === 0) {
    return prompt;
  }
  const glossaryNote = buildGlossaryPromptInstruction(
    glossaryEntries,
    { sourceLang, targetLang },
    prompt
  );
  if (!glossaryNote) return prompt;
  return `${prompt}\n\n[${glossaryNote}]`;
}
