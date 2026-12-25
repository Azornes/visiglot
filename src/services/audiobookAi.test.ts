import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAudiobookAiProposals,
  buildAudiobookAiPrompt,
  buildAudiobookPassivePacket,
  buildCharacterRosterPrompt,
  buildPersonaSampleText,
  buildRosterExportPacket,
  buildSlidingWindowCharacterBatches,
  mergeCharacterRoster,
  parseAudiobookAiProposals,
  parseCharacterRosterResponse,
  parseRosterImportPacket,
  resolveRosterCharacter,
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

test('two-pass character roster merges aliases, binds voices, and applies style prompts', () => {
  const s1 = createEmptySegment(350, '— Cisza! — szepnął kapitan.', 0);
  s1.id = 'seg-1';
  const prompt = buildCharacterRosterPrompt([s1], 'pl');
  assert.ok(prompt.includes('Merge aliases'));

  const parsed = parseCharacterRosterResponse(
    '[{"name":"Jan Kowalski","aliases":["Jan","kapitan"],"description":"deep male","defaultStylePrompt":"deep calm"}]'
  );
  assert.equal(parsed.length, 1);
  assert.deepEqual(parsed[0].aliases, ['Jan', 'kapitan']);

  const merged = mergeCharacterRoster(parsed, [
    {
      id: 'new',
      name: 'kapitan',
      aliases: ['Kowalski'],
      voiceProfileId: 'vp-jan',
      description: '',
      defaultStylePrompt: null,
    },
  ]);
  assert.equal(merged.length, 1);
  assert.ok(merged[0].aliases.includes('Kowalski'));
  assert.equal(merged[0].voiceProfileId, 'vp-jan');

  assert.equal(resolveRosterCharacter('Kowalski', merged)?.name, 'Jan Kowalski');

  const exported = JSON.stringify(buildRosterExportPacket(merged));
  const reimported = parseRosterImportPacket(exported);
  assert.equal(reimported[0].name, 'Jan Kowalski');

  const castPrompt = buildAudiobookAiPrompt('speakers', [s1], 'pl', 'guarded', merged);
  assert.ok(castPrompt.includes('Jan Kowalski'));
  const proposals = parseAudiobookAiProposals(
    'speakers',
    '[{"id":"seg-1","speaker":"kapitan","stylePrompt":"whispered tense"}]',
    [s1],
    [
      {
        id: 'vp-jan',
        name: 'Jan Voice',
        provider: 'voxcpm',
        voice_name: 'default',
        model: 'openbmb/VoxCPM2',
        reference_audio_path: '',
        reference_text: '',
        style_prompt: '',
      },
    ],
    merged
  );
  assert.equal(proposals[0].speaker, 'Jan Kowalski');
  assert.equal(proposals[0].suggestedVoiceProfileId, 'vp-jan');
  assert.equal(proposals[0].proposedStylePrompt, 'whispered tense');

  const applied = applyAudiobookAiProposals('speakers', [s1], proposals);
  assert.equal(applied[0].speaker, 'Jan Kowalski');
  assert.equal(applied[0].voiceProfileId, 'vp-jan');
  assert.equal(applied[0].stylePrompt, 'whispered tense');
});

test('buildSlidingWindowCharacterBatches splits long books with overlap and builds localized persona samples', () => {
  const segs = Array.from({ length: 8 }, (_, idx) => {
    const s = createEmptySegment(350, `Segment ${idx} ` + 'a'.repeat(400), idx);
    s.id = `s-${idx}`;
    return s;
  });
  const windows = buildSlidingWindowCharacterBatches(segs, 1_100, 1, 10);
  assert.ok(windows.length >= 3);
  assert.equal(windows[0][0].id, 's-0');
  // Overlapping boundary segment appears in consecutive windows
  assert.equal(windows[0][windows[0].length - 1].id, windows[1][0].id);

  assert.ok(buildPersonaSampleText('Anna', 'pl').includes('Nazywam się Anna'));
  assert.ok(buildPersonaSampleText('Anna', 'de').includes('Mein Name ist Anna'));
  assert.ok(buildPersonaSampleText('Anna', 'ar').includes('اسمي Anna'));
  assert.ok(buildPersonaSampleText('Anna', 'en').includes('My name is Anna'));
});
