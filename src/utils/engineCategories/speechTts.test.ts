import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_TTS_IDS,
  buildSpeechSelectGroups,
  buildTtsSelectGroups,
} from './speechTts.ts';
import { changeLanguage, DEFAULT_LOCALE } from '../../i18n/index.ts';

before(async () => {
  await changeLanguage('en');
});

after(async () => {
  await changeLanguage(DEFAULT_LOCALE);
});

test('buildSpeechSelectGroups tracks API key readiness and drops empty cloud group when disabled', () => {
  const unconfigured = buildSpeechSelectGroups({
    groqApiKey: '  ',
    openaiApiKey: '',
  });
  const cloudOpts = unconfigured[0].options;
  assert.equal(cloudOpts.find((o) => o.value === 'groq_whisper')?.readiness?.status, 'needs_config');
  assert.equal(cloudOpts.find((o) => o.value === 'openai_whisper')?.readiness?.status, 'needs_config');
  assert.equal(cloudOpts.find((o) => o.value === 'custom_whisper')?.readiness?.status, 'needs_config');

  const configured = buildSpeechSelectGroups({
    groqApiKey: 'gsk_test',
    openaiApiKey: 'sk_test',
  });
  assert.equal(configured[0].options.find((o) => o.value === 'groq_whisper')?.readiness?.status, 'ready');
  assert.equal(configured[0].options.find((o) => o.value === 'openai_whisper')?.readiness?.status, 'ready');

  const hiddenUnready = buildSpeechSelectGroups({
    hideUnready: true,
    groqApiKey: '',
    openaiApiKey: 'sk_test',
  });
  assert.deepEqual(
    hiddenUnready[0].options.map((o) => o.value),
    ['openai_whisper', 'custom_whisper']
  );

  // Disabling all 3 cloud engines (including _speech suffix) omits cloud group completely
  const noCloud = buildSpeechSelectGroups({
    disabledPlugins: ['groq_whisper_speech', 'openai_whisper', 'custom_whisper_speech'],
  });
  assert.equal(noCloud.length, 1);
  assert.ok(noCloud[0].options.some((o) => o.value === 'whisper'));
  assert.ok(noCloud[0].options.some((o) => o.value === 'moss-transcribe-diarize'));
  assert.ok(noCloud[0].options.some((o) => o.value === 'moonshine'));
  assert.ok(noCloud[0].options.some((o) => o.value === 'funasr-nano'));
  assert.ok(noCloud[0].options.some((o) => o.value === 'medasr'));
});

test('buildSpeechSelectGroups attaches DLL badges to builtins and distinguishes whistle vs generic plugins', () => {
  const groups = buildSpeechSelectGroups({
    disabledPlugins: ['skipped_stt'],
    nativePlugins: [
      {
        id: 'groq_whisper',
        name: 'Groq (.dll)',
        file_name: 'groq.dll',
        path: 'plugins/groq.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: true,
      },
      {
        id: 'openai_whisper',
        name: 'OpenAI (.dll)',
        file_name: 'openai.dll',
        path: 'plugins/openai.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: true,
      },
      {
        id: 'custom_whisper',
        name: 'Custom (.dll)',
        file_name: 'custom.dll',
        path: 'plugins/custom.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: true,
      },
      {
        id: 'whistle_cpp',
        name: 'Whistle C++ (.dll)',
        file_name: 'whistle.dll',
        path: 'plugins/whistle.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: true,
      },
      {
        id: 'my_custom_asr',
        name: 'My Custom ASR (.dll)',
        file_name: 'my_custom_asr.dll',
        path: 'plugins/my_custom_asr.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: true,
      },
      {
        id: 'skipped_stt',
        name: 'Skipped STT',
        file_name: 'skipped.dll',
        path: 'plugins/skipped.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: true,
      },
      {
        id: 'ocr_only_plugin',
        name: 'OCR Only',
        file_name: 'ocr.dll',
        path: 'plugins/ocr.dll',
        has_ocr: true,
        has_translator: false,
        has_speech: false,
      },
    ],
  });

  const cloud = groups[0].options;
  assert.equal(cloud.find((o) => o.value === 'groq_whisper')?.badge, '.DLL');
  assert.equal(cloud.find((o) => o.value === 'openai_whisper')?.badge, '.DLL');
  assert.equal(cloud.find((o) => o.value === 'custom_whisper')?.badge, '.DLL');

  const pluginGroup = groups[2];
  assert.ok(pluginGroup);
  assert.deepEqual(
    pluginGroup.options.map((o) => o.value),
    ['whistle_cpp', 'my_custom_asr']
  );
  assert.equal(pluginGroup.options[0].badge, '100% OFFLINE');
  assert.equal(pluginGroup.options[1].label, 'My Custom ASR');
  assert.equal(pluginGroup.options[1].badge, '.DLL');
});

test('buildTtsSelectGroups honors BUILTIN_TTS_IDS, geminiApiKey/openaiApiKey readiness, and hideUnready', () => {
  assert.ok(BUILTIN_TTS_IDS.has('piper_tts'));
  assert.ok(BUILTIN_TTS_IDS.has('audiocpp'));
  assert.ok(BUILTIN_TTS_IDS.has('gemini-tts'));

  const defaults = buildTtsSelectGroups();
  assert.equal(defaults.length, 2);
  const localValues = defaults[0].options.map((o) => o.value);
  assert.deepEqual(localValues, [
    'web_speech',
    'piper_tts',
    'pocket_tts',
    'audiocpp',
    'fish-speech',
    'dots-tts',
    'voxcpm',
  ]);
  const cloudValues = defaults[1].options.map((o) => o.value);
  assert.deepEqual(cloudValues, ['gemini-tts', 'openai', 'custom_http']);
  assert.equal(defaults[1].options[0].readiness?.status, 'needs_config');
  assert.equal(defaults[1].options[1].readiness?.status, 'needs_config');

  const withKeys = buildTtsSelectGroups({
    hideUnready: true,
    openaiApiKey: 'sk_tts',
    geminiApiKey: 'AIza_test',
  } as Parameters<typeof buildTtsSelectGroups>[0] & { geminiApiKey: string });
  assert.equal(withKeys[1].options.find((o) => o.value === 'gemini-tts')?.readiness?.status, 'ready');
  assert.equal(withKeys[1].options.find((o) => o.value === 'openai')?.readiness?.status, 'ready');

  const hidden = buildTtsSelectGroups({ hideUnready: true, openaiApiKey: '' });
  assert.deepEqual(
    hidden[1].options.map((o) => o.value),
    ['custom_http']
  );
});

test('buildTtsSelectGroups drops empty groups on disabledPlugins and surfaces external TTS plugins', () => {
  const onlyPlugins = buildTtsSelectGroups({
    disabledPlugins: [
      'web_speech',
      'piper_tts_tts',
      'pocket_tts',
      'audiocpp',
      'fish-speech',
      'dots-tts',
      'voxcpm',
      'gemini-tts',
      'openai_tts',
      'custom_http_tts',
    ],
    nativePlugins: [
      {
        id: 'piper_tts',
        name: 'Piper (.dll)',
        file_name: 'piper.dll',
        path: 'plugins/piper.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: false,
        has_tts: true,
      },
      {
        id: 'ext_voice_dll',
        name: 'External Voice (.dll)',
        file_name: 'ext_voice.dll',
        path: 'plugins/ext_voice.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: false,
        has_tts: true,
      },
    ],
  });

  assert.equal(onlyPlugins.length, 1);
  assert.deepEqual(
    onlyPlugins[0].options.map((o) => o.value),
    ['ext_voice_dll']
  );
  assert.equal(onlyPlugins[0].options[0].label, 'External Voice');

  const withDllBadges = buildTtsSelectGroups({
    nativePlugins: [
      {
        id: 'piper_tts',
        name: 'Piper',
        file_name: 'piper.dll',
        path: 'plugins/piper.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: false,
        has_tts: true,
      },
      {
        id: 'pocket_tts',
        name: 'Pocket',
        file_name: 'pocket.dll',
        path: 'plugins/pocket.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: false,
        has_tts: true,
      },
      {
        id: 'openai_tts',
        name: 'OpenAI TTS',
        file_name: 'openai.dll',
        path: 'plugins/openai.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: false,
        has_tts: true,
      },
      {
        id: 'custom_http_tts',
        name: 'HTTP TTS',
        file_name: 'http.dll',
        path: 'plugins/http.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: false,
        has_tts: true,
      },
    ],
  });
  const flat = withDllBadges.flatMap((g) => g.options);
  assert.equal(flat.find((o) => o.value === 'piper_tts')?.badge, '.DLL');
  assert.equal(flat.find((o) => o.value === 'pocket_tts')?.badge, '.DLL');
  assert.equal(flat.find((o) => o.value === 'openai')?.badge, '.DLL');
  assert.equal(flat.find((o) => o.value === 'custom_http')?.badge, '.DLL');
});
