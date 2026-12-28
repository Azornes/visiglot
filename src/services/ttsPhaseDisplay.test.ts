import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getModelBadgeColorVar,
  getPhaseToneColorVar,
  resolveTtsPhaseDisplay,
} from './ttsPhaseDisplay.ts';

const mockT = (key: string, opts?: Record<string, unknown>): string => {
  const base = typeof opts?.defaultValue === 'string' ? opts.defaultValue : key;
  return base.replace(/\{\{(\w+)\}\}/g, (_, k) => String(opts?.[k] ?? `{{${k}}}`));
};

test('resolveTtsPhaseDisplay maps server startup, model load, warmup, and loaded states', () => {
  const starting = resolveTtsPhaseDisplay(
    { phase: 'starting_server', model: 'drama-3', backend: 'audiocpp', detail: 'cuda' },
    mockT,
    'fallback'
  );
  assert.equal(starting.modelBadge, 'starting');
  assert.equal(starting.isIndeterminateLoad, true);
  assert.equal(starting.modelLoadPct, null);
  assert.equal(getModelBadgeColorVar(starting.modelBadge), 'var(--c-new)');

  const loadingNoPct = resolveTtsPhaseDisplay(
    { phase: 'loading_model', model: 'drama-3', backend: 'audiocpp', modelLoaded: false },
    mockT,
    'fallback'
  );
  assert.equal(loadingNoPct.modelBadge, 'loading');
  assert.equal(loadingNoPct.isIndeterminateLoad, true);
  assert.match(loadingNoPct.label, /drama-3/);

  const loadingPct = resolveTtsPhaseDisplay(
    { phase: 'loading_model', model: 'drama-3', backend: 'audiocpp', progress: 0.42 },
    mockT,
    'fallback'
  );
  assert.equal(loadingPct.isIndeterminateLoad, false);
  assert.equal(loadingPct.modelLoadPct, 42);
  assert.match(loadingPct.label, /42%/);

  const loadedSynth = resolveTtsPhaseDisplay(
    { phase: 'synthesizing', model: 'drama-3', backend: 'audiocpp', modelLoaded: true, chunkIndex: 2, chunkTotal: 4 },
    mockT,
    'fallback'
  );
  assert.equal(loadedSynth.modelBadge, 'loaded');
  assert.equal(getModelBadgeColorVar(loadedSynth.modelBadge), 'var(--c-working)');
  assert.equal(getPhaseToneColorVar(loadedSynth.tone), 'var(--c-processing)');
  assert.match(loadedSynth.label, /2\/4/);
  assert.match(loadedSynth.compactLabel, /\(2\/4\)/);
});

test('resolveTtsPhaseDisplay handles ASR, speaker, cached, failed, and null events', () => {
  assert.equal(resolveTtsPhaseDisplay(null, mockT, 'Default').label, 'Default');

  const asr = resolveTtsPhaseDisplay({ phase: 'verifying_asr' }, mockT, 'Default');
  assert.equal(asr.label, 'Verifying audio with ASR…');

  const spk = resolveTtsPhaseDisplay({ phase: 'verifying_speaker' }, mockT, 'Default');
  assert.equal(spk.label, 'Checking voice similarity…');

  const cached = resolveTtsPhaseDisplay({ phase: 'cached' }, mockT, 'Default');
  assert.equal(cached.tone, 'working');

  const failed = resolveTtsPhaseDisplay({ phase: 'failed', detail: 'OOM' }, mockT, 'Default');
  assert.equal(failed.tone, 'errored');
  assert.match(failed.label, /OOM/);
});
