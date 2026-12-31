import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assessModelPolishReadiness,
  checkTrainingConfigWarnings,
  detectEosCollapse,
  getPolishTrainingProfile,
  summarizePolishReadiness,
} from './voicePolishAdvisor.ts';

test('resolves training and catalog aliases to the same measured profile', () => {
  const a = getPolishTrainingProfile('voxcpm2');
  const b = getPolishTrainingProfile('openbmb/VoxCPM2');
  assert.ok(a && b);
  assert.equal(a.canonicalKey, b.canonicalKey);
  assert.equal(a.recommended.learningRate, 1e-4);

  const d1 = getPolishTrainingProfile('fish-drama3');
  const d2 = getPolishTrainingProfile('drama-3');
  assert.equal(d1?.canonicalKey, 'drama-3');
  assert.equal(d2?.canonicalKey, 'drama-3');
});

test('detects EOS collapse loops from duration or severe runaway WER', () => {
  assert.equal(
    detectEosCollapse({
      language: 'pl',
      durationSec: 655.28,
      text: 'Wieczorem przy ulicy Lipowej zapala się dwanaście starych latarni.',
    }),
    true
  );
  assert.equal(
    detectEosCollapse({
      language: 'pl',
      durationSec: 18.0,
      werPct: 140,
      text: 'Test',
    }),
    true
  );
  assert.equal(
    detectEosCollapse({
      language: 'pl',
      durationSec: 4.32,
      werPct: 0.0,
      text: 'Wieczorem przy ulicy Lipowej zapala się dwanaście starych latarni.',
    }),
    false
  );
});

test('classifies Polish readiness tiers accurately from real measurements', () => {
  const vox2 = assessModelPolishReadiness('openbmb/VoxCPM2', [
    { language: 'pl', werPct: 0.0, spkSimPct: 75.4, durationSec: 3.84 },
    { language: 'pl', werPct: 50.0, spkSimPct: 77.7, durationSec: 5.92 },
  ]);
  assert.equal(vox2.tier, 'strong');
  assert.equal(vox2.bestPlWerPct, 0.0);
  assert.equal(vox2.bestPlSpkSimPct, 77.7);

  const cb = assessModelPolishReadiness('chatterbox', [
    { language: 'pl', werPct: 44.4, spkSimPct: 78.3, durationSec: 3.8 },
  ]);
  assert.equal(cb.tier, 'needs-training');

  const f5 = assessModelPolishReadiness('f5-tts', [
    { language: 'pl', werPct: 111.1, spkSimPct: 72.8, durationSec: 4.98 },
  ]);
  assert.equal(f5.tier, 'weak-base');

  const iro = assessModelPolishReadiness('irodori-tts-v5', [
    { language: 'ja', werPct: 12.5, spkSimPct: 61.3, durationSec: 5.08 },
  ]);
  assert.equal(iro.tier, 'weak-base');

  const q3Collapse = assessModelPolishReadiness('qwen3-tts-1.7b-base', [
    { language: 'pl', durationSec: 655.28, text: 'Wieczorem przy ulicy Lipowej...' },
  ]);
  assert.equal(q3Collapse.tier, 'eos-collapse');
  assert.equal(q3Collapse.eosCollapseDetected, true);

  const summary = summarizePolishReadiness([vox2, cb, f5, iro, q3Collapse]);
  assert.deepEqual(summary, {
    strong: 1,
    needsTraining: 1,
    weakBase: 2,
    eosCollapse: 1,
    untested: 0,
  });
});

test('flags dangerous training hyperparameters based on real failure modes', () => {
  const q3Warn = checkTrainingConfigWarnings('qwen3-tts-1.7b-base', 'pl', {
    epochs: 2,
    learningRate: 2e-5,
    loraRank: 16,
  });
  assert.equal(q3Warn.length, 1);
  assert.equal(q3Warn[0].code, 'eosCollapseRisk');
  assert.equal(q3Warn[0].severity, 'error');
  assert.equal(q3Warn[0].suggestedValue, '0.000002');

  const q3Safe = checkTrainingConfigWarnings('qwen3-tts-1.7b-base', 'pl', {
    epochs: 2,
    learningRate: 2e-6,
    loraRank: 16,
  });
  assert.equal(q3Safe.length, 0);

  const cbWarn = checkTrainingConfigWarnings('chatterbox', 'pl', {
    epochs: 2,
    learningRate: 1e-4,
    loraRank: 32,
  });
  assert.equal(cbWarn[0].code, 'undertrainedPl');

  const cvWarn = checkTrainingConfigWarnings('cosyvoice3', 'pl', {
    epochs: 3,
    learningRate: 1e-4,
    loraRank: 16,
  });
  assert.equal(cvWarn[0].code, 'lowRankPl');

  const iroWarn = checkTrainingConfigWarnings('irodori-tts-v5', 'pl', {
    epochs: 2,
    learningRate: 1e-4,
    loraRank: 16,
  });
  assert.equal(iroWarn[0].code, 'wrongScriptTokenizer');
});
