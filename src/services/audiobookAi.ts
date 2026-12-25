import type {
  AudiobookCharacterEntry,
  AudiobookSegment,
  VoiceProfile,
} from '../types/index.ts';

export type AudiobookAiMode = 'cleanup' | 'tts_optimize' | 'speakers';
export type AudiobookOptimizeStrictness = 'guarded' | 'flexible';

export interface AudiobookAiProposalItem {
  segmentId: string;
  originalText: string;
  proposedText?: string;
  speaker?: string;
  proposedStylePrompt?: string;
  suggestedVoiceProfileId?: string | null;
  accepted: boolean;
}

export interface AudiobookRosterPacket {
  schema: 'visiglot.audiobook.roster.v1';
  characters: AudiobookCharacterEntry[];
}

export interface AudiobookPassivePacketItem {
  id: string;
  text: string;
  spokenTextOverride?: string | null;
  speaker?: string | null;
}

export interface AudiobookPassivePacket {
  schema: 'visiglot.audiobook.dispatch.v1';
  task: AudiobookAiMode;
  chapterId: string;
  chapterTitle: string;
  language: string;
  items: AudiobookPassivePacketItem[];
}

export function extractJsonPayload(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = (fenced ? fenced[1] : trimmed).trim();
  const arrStart = candidate.indexOf('[');
  const objStart = candidate.indexOf('{');
  let start = -1;
  let end = -1;
  if (arrStart >= 0 && (objStart < 0 || arrStart < objStart)) {
    start = arrStart;
    end = candidate.lastIndexOf(']');
  } else if (objStart >= 0) {
    start = objStart;
    end = candidate.lastIndexOf('}');
  }
  if (start < 0 || end <= start) {
    throw new Error('Response does not contain valid JSON array/object.');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

export function buildCharacterRosterPrompt(
  segments: readonly AudiobookSegment[],
  language: string,
  existingRoster: readonly AudiobookCharacterEntry[] = []
): string {
  const snippet = segments.map((s) => s.text).join('\n').slice(0, 12_000);
  const known =
    existingRoster.length > 0
      ? `Existing roster (keep exact names/merge aliases): ${JSON.stringify(
          existingRoster.map((c) => ({ name: c.name, aliases: c.aliases }))
        )}\n`
      : '';
  return [
    `You extract the speaking characters from a book excerpt in language "${language}" for multi-voice audiobook casting.`,
    'Always include "Narrator" for descriptive narration. Merge aliases referring to the same person (e.g., "Jan", "kapitan", "Kowalski" -> name: "Jan Kowalski", aliases: ["Jan", "kapitan", "Kowalski"]).',
    'Provide a brief voice casting description and optional default delivery style prompt (e.g. "warm calm narrator", "deep raspy male").',
    known +
      'Return ONLY a JSON array: [{"name":"...","aliases":["..."],"description":"...","defaultStylePrompt":"..."}].',
    `Excerpt:\n${snippet}`,
  ].join('\n');
}

/**
 * Splits a multi-chapter book into overlapping character-capped windows so
 * Pass 1 character extraction discovers late-appearing characters and merges
 * aliases across the entire book instead of only the first chapter.
 */
export function buildSlidingWindowCharacterBatches(
  segments: readonly AudiobookSegment[],
  maxCharsPerWindow = 10_000,
  overlapSegments = 2,
  maxWindows = 12
): AudiobookSegment[][] {
  if (segments.length === 0) return [];
  const cap = Math.max(1_000, maxCharsPerWindow);
  const overlap = Math.max(0, Math.min(overlapSegments, 6));
  const windows: AudiobookSegment[][] = [];
  let start = 0;

  while (start < segments.length && windows.length < maxWindows) {
    const batch: AudiobookSegment[] = [];
    let totalChars = 0;
    let i = start;
    while (i < segments.length) {
      const seg = segments[i];
      const len = seg.text.length + 1;
      if (batch.length > 0 && totalChars + len > cap) break;
      batch.push(seg);
      totalChars += len;
      i += 1;
    }
    if (batch.length === 0) break;
    windows.push(batch);
    if (i >= segments.length) break;
    start = Math.max(start + 1, i - overlap);
  }
  return windows;
}

/** Builds a clean short audition sentence for VoiceDesign -> Clone persona generation. */
export function buildPersonaSampleText(characterName: string, language: string): string {
  const norm = (language || 'en').toLowerCase();
  if (norm.startsWith('pl')) {
    return `Nazywam się ${characterName}. To jest próbka mojego głosu nagrana na potrzeby wielogłosowego audiobooka.`;
  }
  if (norm.startsWith('de')) {
    return `Mein Name ist ${characterName}. Dies ist eine kurze Stimmprobe für die Hörbuchproduktion.`;
  }
  if (norm.startsWith('ar')) {
    return `اسمي ${characterName}. هذه عينة صوتية قصيرة لإنتاج الكتاب الصوتي.`;
  }
  return `My name is ${characterName}. This is a clean reference sample recorded for consistent audiobook narration.`;
}

function makeRosterId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  return `char-${slug || 'speaker'}-${Math.random().toString(36).slice(2, 6)}`;
}

export function mergeCharacterRoster(
  existing: readonly AudiobookCharacterEntry[],
  incoming: readonly AudiobookCharacterEntry[]
): AudiobookCharacterEntry[] {
  const merged = existing.map((c) => ({
    ...c,
    aliases: [...(c.aliases ?? [])],
  }));

  const matchesEntry = (a: AudiobookCharacterEntry, b: AudiobookCharacterEntry): boolean => {
    const aTerms = new Set(
      [a.name, ...(a.aliases ?? [])].map((t) => t.trim().toLowerCase()).filter(Boolean)
    );
    const bTerms = [b.name, ...(b.aliases ?? [])]
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    return bTerms.some((term) => aTerms.has(term));
  };

  for (const item of incoming) {
    const name = item.name.trim();
    if (!name) continue;
    const hit = merged.find((m) => matchesEntry(m, item));
    if (hit) {
      const seen = new Set(
        [hit.name, ...hit.aliases].map((s) => s.trim().toLowerCase()).filter(Boolean)
      );
      for (const candidate of [item.name, ...(item.aliases ?? [])]) {
        const clean = candidate.trim();
        if (clean && !seen.has(clean.toLowerCase())) {
          hit.aliases.push(clean);
          seen.add(clean.toLowerCase());
        }
      }
      if (!hit.description && item.description) hit.description = item.description;
      if (!hit.voiceProfileId && item.voiceProfileId) hit.voiceProfileId = item.voiceProfileId;
      if (!hit.defaultStylePrompt && item.defaultStylePrompt) {
        hit.defaultStylePrompt = item.defaultStylePrompt;
      }
    } else {
      merged.push({
        id: item.id || makeRosterId(name),
        name,
        aliases: Array.from(
          new Set(
            (item.aliases ?? [])
              .map((a) => a.trim())
              .filter((a) => a && a.toLowerCase() !== name.toLowerCase())
          )
        ),
        voiceProfileId: item.voiceProfileId ?? null,
        description: item.description?.trim() ?? '',
        defaultStylePrompt: item.defaultStylePrompt?.trim() || null,
      });
    }
  }

  return merged;
}

export function parseCharacterRosterResponse(
  rawResponse: string,
  voiceProfiles: readonly VoiceProfile[] = []
): AudiobookCharacterEntry[] {
  const parsed = extractJsonPayload(rawResponse);
  const rows = Array.isArray(parsed)
    ? parsed
    : (parsed as { characters?: unknown[] })?.characters;
  if (!Array.isArray(rows)) {
    throw new Error('Expected a JSON array of characters.');
  }
  const result: AudiobookCharacterEntry[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!name) continue;
    const rawAliases = Array.isArray(rec.aliases)
      ? rec.aliases.filter((a): a is string => typeof a === 'string').map((a) => a.trim())
      : [];
    const lowerName = name.toLowerCase();
    const matchedProfile = voiceProfiles.find((vp) => {
      const vpName = vp.name.trim().toLowerCase();
      return vpName === lowerName || vpName.includes(lowerName) || lowerName.includes(vpName);
    });
    result.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : makeRosterId(name),
      name,
      aliases: Array.from(new Set(rawAliases.filter((a) => a && a.toLowerCase() !== lowerName))),
      voiceProfileId:
        typeof rec.voiceProfileId === 'string' && rec.voiceProfileId.trim()
          ? rec.voiceProfileId.trim()
          : (matchedProfile?.id ?? null),
      description: typeof rec.description === 'string' ? rec.description.trim() : '',
      defaultStylePrompt:
        typeof rec.defaultStylePrompt === 'string' && rec.defaultStylePrompt.trim()
          ? rec.defaultStylePrompt.trim()
          : null,
    });
  }
  return mergeCharacterRoster([], result);
}

export function buildRosterExportPacket(
  characters: readonly AudiobookCharacterEntry[]
): AudiobookRosterPacket {
  return {
    schema: 'visiglot.audiobook.roster.v1',
    characters: [...characters],
  };
}

export function parseRosterImportPacket(
  rawJson: string,
  voiceProfiles: readonly VoiceProfile[] = []
): AudiobookCharacterEntry[] {
  return parseCharacterRosterResponse(rawJson, voiceProfiles);
}

export function resolveRosterCharacter(
  speaker: string,
  roster: readonly AudiobookCharacterEntry[]
): AudiobookCharacterEntry | null {
  const norm = speaker.trim().toLowerCase();
  if (!norm) return null;
  for (const entry of roster) {
    if (entry.name.trim().toLowerCase() === norm) return entry;
    if ((entry.aliases ?? []).some((a) => a.trim().toLowerCase() === norm)) return entry;
  }
  return null;
}

export function buildAudiobookAiPrompt(
  mode: AudiobookAiMode,
  segments: readonly AudiobookSegment[],
  language: string,
  strictness: AudiobookOptimizeStrictness = 'guarded',
  characterRoster: readonly AudiobookCharacterEntry[] = []
): string {
  const payload = segments.map((s) => ({
    id: s.id,
    text: s.text,
  }));
  const jsonInput = JSON.stringify(payload);

  if (mode === 'cleanup') {
    return [
      `You clean OCR/PDF/EPUB narration text in language "${language}" for an audiobook.`,
      'Remove stray page numbers, repeated running headers/footers, broken hyphenation across words, and stray symbols.',
      'Do NOT summarize, delete story sentences, or translate.',
      'Return ONLY a JSON array of objects: [{"id":"...","text":"cleaned text"}]. Keep every id exactly once.',
      `Input: ${jsonInput}`,
    ].join('\n');
  }

  if (mode === 'tts_optimize') {
    const rule =
      strictness === 'guarded'
        ? 'GUARDED mode: only expand numerals, dates, currencies, Roman numerals, units, and common abbreviations into spoken words. Do not rephrase sentences.'
        : 'FLEXIBLE mode: expand numerals/abbreviations AND lightly adjust punctuation for natural spoken cadence while preserving exact facts and meaning.';
    return [
      `You prepare narration text in language "${language}" for Text-to-Speech synthesis.`,
      rule,
      'Return ONLY a JSON array of objects: [{"id":"...","spokenText":"..."}]. Keep every id exactly once.',
      `Input: ${jsonInput}`,
    ].join('\n');
  }

  const rosterLine =
    characterRoster.length > 0
      ? `Canonical character roster (use exact "name" values and resolve aliases): ${JSON.stringify(
          characterRoster.map((c) => ({
            name: c.name,
            aliases: c.aliases,
            defaultStylePrompt: c.defaultStylePrompt ?? undefined,
          }))
        )}`
      : 'Use "Narrator" for descriptive prose. Use consistent character names for direct dialogue.';

  return [
    `You identify the active speaker and optional emotional delivery cue for each narration segment in language "${language}".`,
    rosterLine,
    'Return ONLY a JSON array of objects: [{"id":"...","speaker":"Narrator or Character Name","stylePrompt":"optional short English emotion/tone cue like whispered, tense, warm calm"}]. Keep every id exactly once.',
    `Input: ${jsonInput}`,
  ].join('\n');
}

function isReasonableRewrite(original: string, candidate: string): boolean {
  const o = original.trim();
  const c = candidate.trim();
  if (!c) return false;
  if (o.length >= 20 && c.length < o.length * 0.45) return false;
  if (c.length > Math.max(200, o.length * 3.0)) return false;
  return true;
}

export function parseAudiobookAiProposals(
  mode: AudiobookAiMode,
  rawResponse: string,
  segments: readonly AudiobookSegment[],
  voiceProfiles: readonly VoiceProfile[],
  characterRoster: readonly AudiobookCharacterEntry[] = []
): AudiobookAiProposalItem[] {
  const parsed = extractJsonPayload(rawResponse);
  const rows = Array.isArray(parsed)
    ? parsed
    : (parsed as { items?: unknown[] })?.items;
  if (!Array.isArray(rows)) {
    throw new Error('Expected a JSON array of segment updates.');
  }

  const byId = new Map(segments.map((s) => [s.id, s]));
  const proposals: AudiobookAiProposalItem[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!id || seen.has(id)) continue;
    const seg = byId.get(id);
    if (!seg) continue;
    seen.add(id);

    if (mode === 'cleanup') {
      const next = typeof rec.text === 'string' ? rec.text.trim() : '';
      if (!isReasonableRewrite(seg.text, next) || next === seg.text.trim()) continue;
      proposals.push({
        segmentId: id,
        originalText: seg.text,
        proposedText: next,
        accepted: true,
      });
    } else if (mode === 'tts_optimize') {
      const next =
        typeof rec.spokenText === 'string'
          ? rec.spokenText.trim()
          : typeof rec.text === 'string'
            ? rec.text.trim()
            : '';
      if (!isReasonableRewrite(seg.text, next) || next === (seg.spokenTextOverride || seg.text).trim()) {
        continue;
      }
      proposals.push({
        segmentId: id,
        originalText: seg.text,
        proposedText: next,
        accepted: true,
      });
    } else {
      const rawSpeaker = typeof rec.speaker === 'string' ? rec.speaker.trim() : '';
      if (!rawSpeaker) continue;
      const rosterMatch = resolveRosterCharacter(rawSpeaker, characterRoster);
      const speaker = rosterMatch ? rosterMatch.name : rawSpeaker;
      const lower = speaker.toLowerCase();
      const matched =
        (rosterMatch?.voiceProfileId
          ? voiceProfiles.find((vp) => vp.id === rosterMatch.voiceProfileId)
          : undefined) ??
        voiceProfiles.find(
          (vp) =>
            vp.name.trim().toLowerCase() === lower ||
            vp.name.trim().toLowerCase().includes(lower) ||
            lower.includes(vp.name.trim().toLowerCase())
        );
      const proposedStylePrompt =
        typeof rec.stylePrompt === 'string' && rec.stylePrompt.trim()
          ? rec.stylePrompt.trim()
          : rosterMatch?.defaultStylePrompt?.trim() || undefined;
      proposals.push({
        segmentId: id,
        originalText: seg.text,
        speaker,
        proposedStylePrompt,
        suggestedVoiceProfileId: matched?.id ?? rosterMatch?.voiceProfileId ?? null,
        accepted: true,
      });
    }
  }

  return proposals;
}

export function applyAudiobookAiProposals(
  mode: AudiobookAiMode,
  segments: readonly AudiobookSegment[],
  proposals: readonly AudiobookAiProposalItem[]
): AudiobookSegment[] {
  const byId = new Map(
    proposals.filter((p) => p.accepted).map((p) => [p.segmentId, p])
  );
  return segments.map((seg) => {
    const p = byId.get(seg.id);
    if (!p) return seg;
    if (mode === 'cleanup' && p.proposedText) {
      return {
        ...seg,
        text: p.proposedText,
        status: seg.status === 'completed' ? 'pending' : seg.status,
      };
    }
    if (mode === 'tts_optimize' && p.proposedText) {
      return {
        ...seg,
        spokenTextOverride: p.proposedText,
        status: seg.status === 'completed' ? 'pending' : seg.status,
      };
    }
    if (mode === 'speakers' && p.speaker) {
      return {
        ...seg,
        speaker: p.speaker,
        ...(p.suggestedVoiceProfileId !== undefined && p.suggestedVoiceProfileId !== null
          ? { voiceProfileId: p.suggestedVoiceProfileId }
          : {}),
        ...(p.proposedStylePrompt ? { stylePrompt: p.proposedStylePrompt } : {}),
      };
    }
    return seg;
  });
}

export function buildAudiobookPassivePacket(
  mode: AudiobookAiMode,
  chapterId: string,
  chapterTitle: string,
  language: string,
  segments: readonly AudiobookSegment[]
): AudiobookPassivePacket {
  return {
    schema: 'visiglot.audiobook.dispatch.v1',
    task: mode,
    chapterId,
    chapterTitle,
    language,
    items: segments.map((s) => ({
      id: s.id,
      text: s.text,
      spokenTextOverride: s.spokenTextOverride ?? null,
      speaker: s.speaker ?? null,
    })),
  };
}
