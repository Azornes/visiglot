export interface AttributionLine {
  index: number;
  text: string;
  expectedSpeaker: string;
  isAliasCase?: boolean;
}

export interface AttributionBenchmarkCase {
  id: string;
  language: 'pl' | 'en';
  title: string;
  characters: Array<{ canonical: string; aliases: string[] }>;
  lines: AttributionLine[];
}

export interface AttributionLineScore {
  index: number;
  text: string;
  expectedSpeaker: string;
  predictedSpeaker: string;
  correct: boolean;
  isAliasCase: boolean;
}

export interface AttributionEvaluationResult {
  caseId: string;
  caseTitle: string;
  jsonValid: boolean;
  latencyMs: number;
  accuracyPct: number;
  aliasAccuracyPct: number | null;
  lineScores: AttributionLineScore[];
  rawError?: string;
}

export const DIALOGUE_ATTRIBUTION_CASES: readonly AttributionBenchmarkCase[] = [
  {
    id: 'pl-mystery-aliases',
    language: 'pl',
    title: 'PL: Kryminał — aliasy i zwroty naprzemienne',
    characters: [
      { canonical: 'Narrator', aliases: ['narrator'] },
      { canonical: 'Jan Kowalski', aliases: ['Jan', 'Kapitan', 'Kowalski'] },
      { canonical: 'Anna Nowak', aliases: ['Anna', 'Ania', 'Doktor'] },
    ],
    lines: [
      { index: 0, text: 'Deszcz bębnił o szyby komisariatu przy ulicy Długiej.', expectedSpeaker: 'Narrator' },
      { index: 1, text: '— Panie Kapitanie, raport z sekcji już przyszedł.', expectedSpeaker: 'Anna Nowak', isAliasCase: true },
      { index: 2, text: '— Zostaw go na biurku, Doktor. Czy coś nowego?', expectedSpeaker: 'Jan Kowalski', isAliasCase: true },
      { index: 3, text: '— Ślady na klamce nie pasują do podejrzanego.', expectedSpeaker: 'Anna Nowak' },
      { index: 4, text: '— Więc zaczynamy od nowa — mruknął Kowalski.', expectedSpeaker: 'Jan Kowalski', isAliasCase: true },
    ],
  },
  {
    id: 'pl-dialogue-implicit',
    language: 'pl',
    title: 'PL: Dialog bez didaskaliów (implicit turn-taking)',
    characters: [
      { canonical: 'Narrator', aliases: ['narrator'] },
      { canonical: 'Marek', aliases: ['Mareczek'] },
      { canonical: 'Zofia', aliases: ['Zosia'] },
    ],
    lines: [
      { index: 0, text: '— Widziałaś mój notatnik? — zapytał Marek, zaglądając pod stół.', expectedSpeaker: 'Marek' },
      { index: 1, text: '— Leży na parapecie przy doniczce.', expectedSpeaker: 'Zofia' },
      { index: 2, text: '— Dzięki, Zosiu, bez ciebie bym się spóźnił.', expectedSpeaker: 'Marek' },
      { index: 3, text: '— Następnym razem nie zostawiaj go w kuchni.', expectedSpeaker: 'Zofia' },
      { index: 4, text: 'Chwycił płaszcz i zbiegł po schodach.', expectedSpeaker: 'Narrator' },
    ],
  },
  {
    id: 'en-ship-aliases',
    language: 'en',
    title: 'EN: Sci-Fi bridge — ranks and alias resolution',
    characters: [
      { canonical: 'Narrator', aliases: ['narrator'] },
      { canonical: 'Captain Elena Vance', aliases: ['Elena', 'Captain', 'Vance'] },
      { canonical: 'Engineer Marcus Hale', aliases: ['Marcus', 'Chief', 'Hale'] },
    ],
    lines: [
      { index: 0, text: 'Red emergency strobes swept across the quiet deck.', expectedSpeaker: 'Narrator' },
      { index: 1, text: '"Chief, how long until the coolant seals hold?" asked Vance.', expectedSpeaker: 'Captain Elena Vance', isAliasCase: true },
      { index: 2, text: '"Ten minutes if the hull stops flexing, Captain."', expectedSpeaker: 'Engineer Marcus Hale', isAliasCase: true },
      { index: 3, text: '"You have five. Route auxiliary power to the forward bay."', expectedSpeaker: 'Captain Elena Vance' },
      { index: 4, text: '"Understood, Elena — rerouting now," Hale muttered.', expectedSpeaker: 'Engineer Marcus Hale', isAliasCase: true },
    ],
  },
];

export function buildDialogueAttributionPrompt(item: AttributionBenchmarkCase): string {
  const roster = item.characters
    .map((c) => `- ${c.canonical} (aliases: ${c.aliases.join(', ')})`)
    .join('\n');
  const script = item.lines.map((l) => `${l.index}: ${l.text}`).join('\n');
  return [
    'You are an audiobook script director. Attribute every line to its canonical speaker name from the character list.',
    'Resolve aliases to the canonical name. Narration lines must be attributed to "Narrator".',
    'Return ONLY valid JSON with no markdown fences:',
    '{"attributions":[{"index":0,"speaker":"Canonical Name"}]}',
    '',
    'Characters:',
    roster,
    '',
    'Lines:',
    script,
  ].join('\n');
}

function normalizeSpeakerName(
  raw: string,
  characters: AttributionBenchmarkCase['characters']
): string {
  const clean = raw.trim().toLowerCase();
  if (!clean) return '';
  for (const ch of characters) {
    if (ch.canonical.toLowerCase() === clean) return ch.canonical;
    if (ch.aliases.some((a) => a.toLowerCase() === clean)) return ch.canonical;
  }
  // Substring match fallback for partial titles like "Kowalski" inside "Jan Kowalski".
  for (const ch of characters) {
    if (ch.canonical.toLowerCase().includes(clean) || clean.includes(ch.canonical.toLowerCase())) {
      return ch.canonical;
    }
  }
  return raw.trim();
}

export function extractJsonObjectString(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return candidate.slice(start, end + 1);
  }
  return candidate;
}

export function scoreDialogueAttributionResponse(
  item: AttributionBenchmarkCase,
  rawResponse: string,
  latencyMs: number
): AttributionEvaluationResult {
  let jsonValid = false;
  let parsedRows: Array<{ index?: number; speaker?: string }> = [];
  let rawError: string | undefined;

  try {
    const obj = JSON.parse(extractJsonObjectString(rawResponse)) as {
      attributions?: Array<{ index?: number; speaker?: string }>;
    };
    if (Array.isArray(obj.attributions)) {
      parsedRows = obj.attributions;
      jsonValid = true;
    } else {
      rawError = 'Missing "attributions" array';
    }
  } catch (err) {
    rawError = String(err);
  }

  const byIndex = new Map<number, string>();
  for (const row of parsedRows) {
    if (typeof row.index === 'number' && typeof row.speaker === 'string') {
      byIndex.set(row.index, row.speaker);
    }
  }

  let correctCount = 0;
  let aliasTotal = 0;
  let aliasCorrect = 0;
  const lineScores: AttributionLineScore[] = item.lines.map((line) => {
    const rawPred = byIndex.get(line.index) ?? '';
    const predictedSpeaker = normalizeSpeakerName(rawPred, item.characters);
    const correct = predictedSpeaker.toLowerCase() === line.expectedSpeaker.toLowerCase();
    if (correct) correctCount += 1;
    if (line.isAliasCase) {
      aliasTotal += 1;
      if (correct) aliasCorrect += 1;
    }
    return {
      index: line.index,
      text: line.text,
      expectedSpeaker: line.expectedSpeaker,
      predictedSpeaker,
      correct,
      isAliasCase: Boolean(line.isAliasCase),
    };
  });

  const total = Math.max(1, item.lines.length);
  return {
    caseId: item.id,
    caseTitle: item.title,
    jsonValid,
    latencyMs,
    accuracyPct: Math.round((correctCount / total) * 100),
    aliasAccuracyPct: aliasTotal > 0 ? Math.round((aliasCorrect / aliasTotal) * 100) : null,
    lineScores,
    rawError,
  };
}
