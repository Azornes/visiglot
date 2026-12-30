import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDialogueAttributionPrompt,
  DIALOGUE_ATTRIBUTION_CASES,
  scoreDialogueAttributionResponse,
} from './dialogueAttributionBenchmark.ts';

test('dialogueAttributionBenchmark scores exact canonical and alias answers accurately', () => {
  const item = DIALOGUE_ATTRIBUTION_CASES[0];
  const prompt = buildDialogueAttributionPrompt(item);
  assert.ok(prompt.includes('Jan Kowalski'));
  assert.ok(prompt.includes('Kapitan'));

  const response = JSON.stringify({
    attributions: [
      { index: 0, speaker: 'Narrator' },
      { index: 1, speaker: 'Doktor' },
      { index: 2, speaker: 'Kowalski' },
      { index: 3, speaker: 'Anna Nowak' },
      { index: 4, speaker: 'Jan' },
    ],
  });
  const res = scoreDialogueAttributionResponse(item, response, 420);
  assert.equal(res.jsonValid, true);
  assert.equal(res.accuracyPct, 100);
  assert.equal(res.aliasAccuracyPct, 100);
  assert.equal(res.latencyMs, 420);
});

test('dialogueAttributionBenchmark handles fenced JSON and invalid outputs cleanly', () => {
  const item = DIALOGUE_ATTRIBUTION_CASES[1];
  const fenced = '```json\n{"attributions":[{"index":0,"speaker":"Marek"},{"index":1,"speaker":"Marek"}]}\n```';
  const ok = scoreDialogueAttributionResponse(item, fenced, 150);
  assert.equal(ok.jsonValid, true);
  assert.equal(ok.accuracyPct, 20);
  assert.equal(ok.aliasAccuracyPct, null);

  const bad = scoreDialogueAttributionResponse(item, 'not json at all', 90);
  assert.equal(bad.jsonValid, false);
  assert.equal(bad.accuracyPct, 0);
  assert.ok(bad.rawError);
});
