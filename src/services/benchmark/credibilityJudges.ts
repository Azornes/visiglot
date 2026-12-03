import { bt } from '../benchmarkI18n.ts';

// ---------------------------------------------------------------------------
// 4b. LLM-as-a-Judge Evaluation Prompt & Parser
// ---------------------------------------------------------------------------

export interface LlmJudgeEvaluation {
  sampleId: string;
  engineId: string;
  judgeModel: string;
  /** 1..5 */
  fidelityScore: number;
  /** 1..5 */
  naturalnessScore: number;
  criticalErrors: string[];
  verdict: string;
  /** Normalized 0..100 score after penalties for critical meaning/polarity errors */
  judgeScore100: number;
  evaluatedAt: string;
  rawResponse?: string;
}

export function buildLlmJudgePrompt(params: {
  sourceLang: string;
  targetLang: string;
  sourceText: string;
  referenceTranslation: string;
  candidateTranslation: string;
  engineId: string;
}): string {
  return [
    'Jesteś rygorystycznym audytorem jakości tłumaczeń gier, napisów i UI (LLM-as-a-Judge).',
    'Oceń poniższy przekład kandydata względem oryginału oraz referencji człowieka.',
    'Zwróć WYŁĄCZNIE poprawny obiekt JSON bez żadnego dodatkowego tekstu ani komentarza:',
    '{"fidelity": <int 1-5>, "naturalness": <int 1-5>, "criticalErrors": [<string po polsku jeśli są błędy znaczenia, odwrócenia sensu/przeczenia, zgubione tagi/liczby lub halucynacje>], "verdict": "<krótka ocena 1 zdanie po polsku>"}',
    '',
    `Język źródłowy: ${params.sourceLang}`,
    `Język docelowy: ${params.targetLang}`,
    `Silnik kandydata: ${params.engineId}`,
    `Oryginał: ${params.sourceText}`,
    `Referencja wzorcowa: ${params.referenceTranslation}`,
    `Tłumaczenie kandydata: ${params.candidateTranslation}`,
  ].join('\n');
}

function clamp1to5(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 3;
  return Math.max(1, Math.min(5, Math.round(num)));
}

function extractAndParseJudgeJson(
  rawResponse: string,
  emptyError: string,
  parseError: string
): { parsed: Record<string, unknown>; trimmed: string } {
  const trimmed = (rawResponse || '').trim();
  if (!trimmed) {
    throw new Error(emptyError);
  }

  let jsonCandidate = trimmed;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    jsonCandidate = fenced[1].trim();
  } else {
    const startIdx = trimmed.indexOf('{');
    const endIdx = trimmed.lastIndexOf('}');
    if (startIdx >= 0 && endIdx > startIdx) {
      jsonCandidate = trimmed.slice(startIdx, endIdx + 1);
    }
  }

  try {
    return { parsed: JSON.parse(jsonCandidate) as Record<string, unknown>, trimmed };
  } catch {
    throw new Error(parseError);
  }
}

export function parseLlmJudgeResponse(
  rawResponse: string,
  meta: { sampleId: string; engineId: string; judgeModel: string }
): LlmJudgeEvaluation {
  const { parsed, trimmed } = extractAndParseJudgeJson(
    rawResponse,
    'Pusta odpowiedź z modelu LLM-as-a-Judge.',
    'Nie udało się sparsować odpowiedzi JSON sędziego LLM.'
  );

  const fidelityScore = clamp1to5(parsed.fidelity);
  const naturalnessScore = clamp1to5(parsed.naturalness);
  const criticalErrors = Array.isArray(parsed.criticalErrors)
    ? parsed.criticalErrors
        .map((e) => String(e || '').trim())
        .filter(Boolean)
        .slice(0, 6)
    : [];
  const verdict = String(parsed.verdict || '').trim() || 'Brak słownego uzasadnienia';

  const base100 = ((fidelityScore * 0.55 + naturalnessScore * 0.45) / 5) * 100;
  const penalty = Math.min(40, criticalErrors.length * 14);
  const judgeScore100 = Math.max(0, Math.min(100, Math.round(base100 - penalty)));

  return {
    sampleId: meta.sampleId,
    engineId: meta.engineId,
    judgeModel: meta.judgeModel,
    fidelityScore,
    naturalnessScore,
    criticalErrors,
    verdict,
    judgeScore100,
    evaluatedAt: new Date().toISOString(),
    rawResponse: trimmed,
  };
}

// ---------------------------------------------------------------------------
// 9. Blind Pairwise LLM-as-a-Judge with A/B <-> B/A Order-Swap Consistency
// ---------------------------------------------------------------------------

export type PairwiseWinner = 'a' | 'b' | 'tie';

export interface PairwiseLlmJudgeResult {
  sampleId: string;
  engineA: string;
  engineB: string;
  judgeModel: string;
  pass1Winner: PairwiseWinner;
  pass2SwappedWinner: PairwiseWinner;
  finalWinner: PairwiseWinner;
  positionBiasDetected: boolean;
  confidenceNote: string;
  pass1Reason: string;
  pass2Reason: string;
  evaluatedAt: string;
}

export function buildPairwiseLlmJudgePrompt(params: {
  sourceLang: string;
  targetLang: string;
  sourceText: string;
  referenceTranslation: string;
  candidateA: string;
  candidateB: string;
}): string {
  return [
    'Jesteś ślepym audytorem jakości tłumaczeń gier, napisów i HUD (Blind Pairwise Judge).',
    'Porównaj Kandydat A i Kandydat B względem oryginału oraz referencji człowieka.',
    'Nie faworyzuj kolejności — jeśli oba są równie dobre lub równie słabe, wskaż "tie".',
    'Zwróć WYŁĄCZNIE poprawny obiekt JSON bez dodatkowego tekstu:',
    '{"winner": "A" | "B" | "tie", "reason": "<krótkie uzasadnienie 1 zdanie po polsku>"}',
    '',
    `Język źródłowy: ${params.sourceLang}`,
    `Język docelowy: ${params.targetLang}`,
    `Oryginał: ${params.sourceText}`,
    `Referencja człowieka: ${params.referenceTranslation}`,
    `Kandydat A: ${params.candidateA}`,
    `Kandydat B: ${params.candidateB}`,
  ].join('\n');
}

export function parsePairwiseLlmJudgeResponse(rawResponse: string): {
  winner: PairwiseWinner;
  reason: string;
} {
  const { parsed } = extractAndParseJudgeJson(
    rawResponse,
    'Pusta odpowiedź z modelu LLM w ocenie ślepej pary A/B.',
    'Nie udało się sparsować odpowiedzi JSON ślepego sędziego A/B.'
  );

  const rawWinner = String(parsed.winner || '').trim().toLowerCase();
  const winner: PairwiseWinner =
    rawWinner === 'a' || rawWinner === 'candidate_a'
      ? 'a'
      : rawWinner === 'b' || rawWinner === 'candidate_b'
        ? 'b'
        : 'tie';
  const reason = String(parsed.reason || '').trim() || 'Brak uzasadnienia';

  return { winner, reason };
}

export function evaluatePairwiseSwapConsistency(params: {
  sampleId: string;
  engineA: string;
  engineB: string;
  judgeModel: string;
  rawPass1: string;
  rawPass2Swapped: string;
}): PairwiseLlmJudgeResult {
  const p1 = parsePairwiseLlmJudgeResponse(params.rawPass1);
  const p2Raw = parsePairwiseLlmJudgeResponse(params.rawPass2Swapped);

  // In pass 2, slot A holds engineB and slot B holds engineA, so flip 'a' <-> 'b' back
  const mappedPass2Winner: PairwiseWinner =
    p2Raw.winner === 'a' ? 'b' : p2Raw.winner === 'b' ? 'a' : 'tie';

  const positionBiasDetected = p1.winner !== mappedPass2Winner;
  const finalWinner: PairwiseWinner =
    p1.winner === mappedPass2Winner ? p1.winner : 'tie';

  const confidenceNote = !positionBiasDetected
    ? bt('benchmarks.labsMeta.pairwiseConsistent')
    : bt('benchmarks.labsMeta.pairwiseBiasDetected', {
        p1: p1.winner.toUpperCase(),
        p2: mappedPass2Winner.toUpperCase(),
      });

  return {
    sampleId: params.sampleId,
    engineA: params.engineA,
    engineB: params.engineB,
    judgeModel: params.judgeModel,
    pass1Winner: p1.winner,
    pass2SwappedWinner: mappedPass2Winner,
    finalWinner,
    positionBiasDetected,
    confidenceNote,
    pass1Reason: p1.reason,
    pass2Reason: p2Raw.reason,
    evaluatedAt: new Date().toISOString(),
  };
}
