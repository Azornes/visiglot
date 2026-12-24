import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAudiobookAiProposals,
  buildAudiobookAiPrompt,
  buildAudiobookPassivePacket,
  parseAudiobookAiProposals,
} from './audiobookAi.ts';
import { createEmptySegment } from './audiobookHelpers.ts';

test('buildAudiobookAiPrompt includes guarded/flexible instruction and segment ids', () => {
  const s1 = createEmptySegment(350, 'Spotkanie o 14:30 przy ul. Lipowej.', 0);
  s1.id = 'seg-1';
  const guarded = buildAudiobookAiPrompt('tts_optimize', [s1], 'pl', 'guarded');
  assert.ok(guarded.includes('GUARDED mode'));
  assert.ok(guarded.includes('seg-1'));

  const flex = buildAudiobookAiPrompt('tts_optimize', [s1], 'pl', 'flexible');
  assert.ok(flex.includes('FLEXIBLE mode'));
});

test('parseAudiobookAiProposals validates cleanup, tts_optimize, and speakers', () => {
  const s1 = createEmptySegment(350, 'Rozdział zaczyna się od długiego opisu zamku w górach.', 0);
  s1.id = 'seg-1';
  const s2 = createEmptySegment(350, '— Witaj podróżniku! — rzekł Jan.', 1);
  s2.id = 'seg-2';

  const cleanup = parseAudiobookAiProposals(
    'cleanup',
    '```json\n[{"id":"seg-1","text":"Rozdział zaczyna się od opisu zamku w górach."}]\n```',
    [s1, s2],
    []
  );
  assert.equal(cleanup.length, 1);
  assert.equal(cleanup[0].segmentId, 'seg-1');

  // Rejects overly truncated hallucinations
  const bad = parseAudiobookAiProposals(
    'cleanup',
    '[{"id":"seg-1","text":"ok"}]',
    [s1],
    []
  );
  assert.equal(bad.length, 0);

  const speakers = parseAudiobookAiProposals(
    'speakers',
    '[{"id":"seg-2","speaker":"Jan"}]',
    [s1, s2],
    [
      {
        id: 'vp-jan',
        name: 'Jan',
        provider: 'audiocpp',
        voice_name: 'jan',
        model: 'drama-3',
        reference_audio_path: '',
        reference_text: '',
        style_prompt: '',
        accent: '',
        notes: '',
      },
    ]
  );
  assert.equal(speakers.length, 1);
  assert.equal(speakers[0].suggestedVoiceProfileId, 'vp-jan');

  const updated = applyAudiobookAiProposals('speakers', [s1, s2], speakers);
  assert.equal(updated[1].speaker, 'Jan');
  assert.equal(updated[1].voiceProfileId, 'vp-jan');
});

test('buildAudiobookPassivePacket outputs schema v1 packet', () => {
  const s1 = createEmptySegment(350, 'Hello world.', 0);
  s1.id = 'seg-a';
  const pkt = buildAudiobookPassivePacket('cleanup', 'ch-1', 'Intro', 'en', [s1]);
  assert.equal(pkt.schema, 'visiglot.audiobook.dispatch.v1');
  assert.equal(pkt.items.length, 1);
  assert.equal(pkt.items[0].id, 'seg-a');
});
