import type { AudiobookSegment, VoiceProfile } from '../types/index.ts';

export type AudiobookAiMode = 'cleanup' | 'tts_optimize' | 'speakers';
export type AudiobookOptimizeStrictness = 'guarded' | 'flexible';

export interface AudiobookAiProposalItem {
  segmentId: string;
  originalText: string;
  proposedText?: string;
  speaker?: string;
  suggestedVoiceProfileId?: string | null;
  accepted: boolean;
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

export function buildAudiobookAiPrompt(
  mode: AudiobookAiMode,
  segments: readonly AudiobookSegment[],
  language: string,
  strictness: AudiobookOptimizeStrictness = 'guarded'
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

  return [
    `You identify the active speaker for each narration segment in language "${language}".`,
    'Use "Narrator" for descriptive prose. Use consistent character names for direct dialogue.',
    'Return ONLY a JSON array of objects: [{"id":"...","speaker":"Narrator or Character Name"}]. Keep every id exactly once.',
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
  voiceProfiles: readonly VoiceProfile[]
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
      const speaker = typeof rec.speaker === 'string' ? rec.speaker.trim() : '';
      if (!speaker) continue;
      const lower = speaker.toLowerCase();
      const matched = voiceProfiles.find(
        (vp) =>
          vp.name.trim().toLowerCase() === lower ||
          vp.name.trim().toLowerCase().includes(lower) ||
          lower.includes(vp.name.trim().toLowerCase())
      );
      proposals.push({
        segmentId: id,
        originalText: seg.text,
        speaker,
        suggestedVoiceProfileId: matched?.id ?? null,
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
