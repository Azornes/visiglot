import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSttStopFeedback,
  executeOcrBase64Test,
  executeOcrSnipTest,
  executeSynthesizedTtsTest,
  executeTranslatorSingleTest,
  executeTtsProviderTest,
  isWebSpeechTtsProvider,
  resolveTtsTestVoice,
  runWebSpeechTtsTest,
  type TestFeedbackState,
} from './engineTestHelpers.ts';

function makeT() {
  return (key: string, opts?: Record<string, unknown>) =>
    opts ? `${key}:${JSON.stringify(opts)}` : key;
}

test('executeOcrBase64Test handles success, empty result, and rejection', async () => {
  let okCount = 0;
  let errCount = 0;
  let synced = false;

  const okRes = await executeOcrBase64Test({
    base64: 'YWJj',
    previewImageUrl: 'data:image/png;base64,YWJj',
    lang: 'en',
    engineId: 'windows_ocr',
    engineName: 'Windows OCR',
    includeCopyText: true,
    beforeRun: async () => {
      synced = true;
    },
    deps: {
      ocrImageBase64: async () => '  Hello World  ',
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(synced, true);
  assert.equal(okCount, 1);
  assert.equal(errCount, 0);
  assert.equal(okRes.type, 'success');
  assert.equal(okRes.message, 'Hello World');
  assert.equal(okRes.copyText, 'Hello World');
  assert.equal(okRes.previewImageUrl, 'data:image/png;base64,YWJj');

  const emptyRes = await executeOcrBase64Test({
    base64: 'YWJj',
    lang: 'en',
    engineId: 'windows_ocr',
    engineName: 'Windows OCR',
    deps: {
      ocrImageBase64: async () => '   ',
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(emptyRes.type, 'error');
  assert.match(emptyRes.title, /settings\.ocrTestEmptyTitle/);
  assert.equal(errCount, 1);

  const errRes = await executeOcrBase64Test({
    base64: 'YWJj',
    lang: 'en',
    engineId: 'windows_ocr',
    engineName: 'Windows OCR',
    deps: {
      ocrImageBase64: async () => {
        throw new Error('OCR boom');
      },
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(errRes.type, 'error');
  assert.match(errRes.message, /OCR boom/);
  assert.equal(errCount, 2);
});

test('executeOcrSnipTest handles cancellation, multi-engine failure, and success', async () => {
  let okCount = 0;
  let errCount = 0;

  const cancelled = await executeOcrSnipTest({
    lang: 'en',
    engineId: 'rapid_ocr',
    engineName: 'RapidOCR',
    deps: {
      startInteractiveSnipping: async () => null,
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(cancelled.type, 'info');
  assert.equal(okCount, 0);
  assert.equal(errCount, 0);

  const multiFail = await executeOcrSnipTest({
    lang: 'en',
    engineId: 'rapid_ocr',
    engineName: 'RapidOCR',
    multiEngines: ['rapid_ocr'],
    deps: {
      startInteractiveSnipping: async () => ({
        recognized_text: '',
        image_base64: 'IMG',
        multi_results: [
          {
            engine: 'rapid_ocr',
            success: false,
            text: '',
            error: 'DLL missing',
            duration_ms: 42,
          },
        ],
      }),
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(multiFail.type, 'error');
  assert.equal(multiFail.message, 'DLL missing');
  assert.equal(multiFail.durationMs, 42);
  assert.equal(multiFail.previewImageUrl, 'data:image/png;base64,IMG');
  assert.equal(errCount, 1);

  const snipOk = await executeOcrSnipTest({
    lang: 'en',
    engineId: 'rapid_ocr',
    engineName: 'RapidOCR',
    includeCopyText: true,
    deps: {
      startInteractiveSnipping: async () => ({
        recognized_text: ' Snipped text ',
        image_base64: 'IMG2',
      }),
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(snipOk.type, 'success');
  assert.equal(snipOk.message, 'Snipped text');
  assert.equal(snipOk.copyText, 'Snipped text');
  assert.equal(okCount, 1);
});

test('executeTranslatorSingleTest handles empty input, empty output, success, and errors', async () => {
  let okCount = 0;
  let errCount = 0;

  const emptyInput = await executeTranslatorSingleTest({
    sample: '   ',
    fromLang: 'en',
    toLang: 'pl',
    providerId: 'GoogleFree',
    providerName: 'Google Translate',
    deps: {
      translateText: async () => 'should not run',
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(emptyInput.type, 'error');
  assert.equal(emptyInput.title, 'settings.translationTestEmptyInputTitle');
  assert.equal(errCount, 1);

  const emptyOut = await executeTranslatorSingleTest({
    sample: 'Hello',
    fromLang: 'en',
    toLang: 'pl',
    providerId: 'GoogleFree',
    providerName: 'Google Translate',
    deps: {
      translateText: async () => '  ',
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(emptyOut.type, 'error');
  assert.match(emptyOut.title, /settings\.translationTestEmptyOutputTitle/);
  assert.equal(errCount, 2);

  const ok = await executeTranslatorSingleTest({
    sample: 'Hello',
    fromLang: 'en',
    toLang: 'pl',
    providerId: 'GoogleFree',
    providerName: 'Google Translate',
    includeCopyText: true,
    deps: {
      translateText: async () => 'Cześć',
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(ok.type, 'success');
  assert.equal(ok.message, 'Cześć');
  assert.equal(ok.copyText, 'Cześć');
  assert.equal(okCount, 1);
});

test('isWebSpeechTtsProvider and resolveTtsTestVoice normalize provider aliases and defaults', () => {
  assert.equal(isWebSpeechTtsProvider('web_speech'), true);
  assert.equal(isWebSpeechTtsProvider('WebSpeech'), true);
  assert.equal(isWebSpeechTtsProvider('system'), true);
  assert.equal(isWebSpeechTtsProvider('piper_tts'), false);

  assert.equal(resolveTtsTestVoice('piper_tts', {}), 'pl_PL-gosia-medium');
  assert.equal(resolveTtsTestVoice('piper_tts', { piper_voice: 'en_US-amy-low' }), 'en_US-amy-low');
  assert.equal(resolveTtsTestVoice('openai', {}), 'alloy');
  assert.equal(resolveTtsTestVoice('openai_tts', { openai_voice: 'nova' }), 'nova');
  assert.equal(resolveTtsTestVoice('audiocpp', { voice: 'custom-speaker' }), 'custom-speaker');
});

test('runWebSpeechTtsTest handles completion, error callback, and unavailable speech API', () => {
  const completions: TestFeedbackState[] = [];
  let errCount = 0;

  const startedOk = runWebSpeechTtsTest({
    text: 'Test speech',
    lang: 'pl',
    tts: { speed: 1.2, pitch: 1.0, volume: 0.9, voice: 'Zosia' },
    onComplete: (fb) => completions.push(fb),
    deps: {
      speakText: (_text, opts) => {
        opts.onEnd?.();
        return true;
      },
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(startedOk, true);
  assert.equal(completions[0]?.type, 'success');
  assert.equal(completions[0]?.title, 'settings.ttsPlayedSuccessTitle');
  assert.equal(errCount, 0);

  const startedFail = runWebSpeechTtsTest({
    text: 'Test speech',
    lang: 'pl',
    onComplete: (fb) => completions.push(fb),
    deps: {
      speakText: () => false,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(startedFail, false);
  assert.equal(completions[1]?.type, 'error');
  assert.equal(completions[1]?.title, 'settings.ttsStartFailedTitle');
  assert.equal(errCount, 1);
});

test('executeSynthesizedTtsTest handles success, missing audio with action, and synthesis errors', async () => {
  let errCount = 0;
  let beforeRan = false;
  let passedVoice: string | undefined;

  const okRes = await executeSynthesizedTtsTest({
    text: 'Witaj',
    lang: 'pl',
    providerId: 'openai_tts',
    tts: { openai_voice: 'shimmer', speed: 1.1 },
    includeAudioPreview: true,
    beforeRun: async () => {
      beforeRan = true;
    },
    deps: {
      synthesizeSpeech: async (_text, _lang, _prov, voice) => {
        passedVoice = voice;
        return {
          audio_base64: 'AAAA',
          format: 'mp3',
          sample_rate: 24000,
        };
      },
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(beforeRan, true);
  assert.equal(passedVoice, 'shimmer');
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.dataUrl, 'data:audio/mpeg;base64,AAAA');
    assert.match(okRes.audioMeta, /^MP3 • 24000 Hz • /);
    assert.equal(okRes.feedback.audioUrl, 'data:audio/mpeg;base64,AAAA');
  }

  let downloadedTriggered = false;
  const noAudioRes = await executeSynthesizedTtsTest({
    text: 'Witaj',
    lang: 'pl',
    providerId: 'piper_tts',
    tts: {},
    noAudioAction: (msg) =>
      msg.includes('piper')
        ? { label: 'Download Piper', onClick: () => { downloadedTriggered = true; } }
        : undefined,
    deps: {
      synthesizeSpeech: async () => ({
        audio_base64: '   ',
        format: 'wav',
        sample_rate: 22050,
        message: 'piper voice missing',
      }),
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(noAudioRes.ok, false);
  if (!noAudioRes.ok) {
    assert.equal(noAudioRes.noAudio, true);
    assert.equal(noAudioRes.feedback.type, 'error');
    assert.equal(noAudioRes.feedback.action?.label, 'Download Piper');
    noAudioRes.feedback.action?.onClick();
    assert.equal(downloadedTriggered, true);
  }
  assert.equal(errCount, 1);

  const throwRes = await executeSynthesizedTtsTest({
    text: 'Witaj',
    lang: 'pl',
    providerId: 'piper_tts',
    deps: {
      synthesizeSpeech: async () => {
        throw new Error('TTS network error');
      },
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(throwRes.ok, false);
  assert.match(throwRes.feedback.message, /TTS network error/);
  assert.equal(errCount, 2);
});

test('buildSttStopFeedback handles zero samples, empty transcript, and success modes', () => {
  let okCount = 0;
  let errCount = 0;

  const noSamples = buildSttStopFeedback({
    res: {
      backend: 'native',
      transcript: '',
      usedStreamText: false,
      inputSilent: true,
      sampleCount: 0,
      wavBase64: 'V0FW',
    },
    providerName: 'Whisper',
    includeAudioPreview: true,
    playSuccess: () => okCount++,
    playError: () => errCount++,
    t: makeT(),
  });
  assert.equal(noSamples.type, 'error');
  assert.equal(noSamples.audioUrl, 'data:audio/wav;base64,V0FW');
  assert.equal(errCount, 1);

  const quotedSuccess = buildSttStopFeedback({
    res: {
      backend: 'browser_recorder',
      transcript: '  Hello world  ',
      usedStreamText: false,
      inputSilent: false,
      durationMs: 2500,
      transcribeElapsedMs: 120,
    },
    providerName: 'GroqWhisper',
    quoteSuccessMessage: true,
    playSuccess: () => okCount++,
    playError: () => errCount++,
    t: makeT(),
  });
  assert.equal(quotedSuccess.type, 'success');
  assert.equal(quotedSuccess.message, '"Hello world"');
  assert.equal(quotedSuccess.copyText, undefined);
  assert.equal(okCount, 1);

  const previewSuccess = buildSttStopFeedback({
    res: {
      backend: 'native',
      transcript: '  Cześć  ',
      usedStreamText: false,
      inputSilent: false,
      sampleCount: 16000,
      durationMs: 1500,
      transcribeElapsedMs: 95,
      wavBase64: 'UklGRg==',
    },
    providerName: 'Whistle',
    includeAudioPreview: true,
    playSuccess: () => okCount++,
    playError: () => errCount++,
    t: makeT(),
  });
  assert.equal(previewSuccess.type, 'success');
  assert.equal(previewSuccess.message, 'Cześć');
  assert.equal(previewSuccess.copyText, 'Cześć');
  assert.equal(previewSuccess.durationMs, 95);
  assert.equal(previewSuccess.audioUrl, 'data:audio/wav;base64,UklGRg==');
  assert.equal(previewSuccess.audioMeta, '1.5 s • WAV');
  assert.equal(okCount, 2);
});

test('executeTtsProviderTest dispatches WebSpeech vs synthesized TTS and tracks playing/feedback state', async () => {
  const feedbackLog: Array<TestFeedbackState | null> = [];
  const playingStates: boolean[] = [];

  await executeTtsProviderTest({
    text: 'Hello',
    lang: 'en',
    providerId: 'web_speech',
    setPlaying: (v) => playingStates.push(v),
    setFeedback: (fb) => feedbackLog.push(fb),
    playDataUrl: async () => {},
    deps: {
      speakText: (_txt, opts) => {
        opts.onEnd?.();
        return true;
      },
      synthesizeSpeech: async () => {
        throw new Error('should not synthesize for web_speech');
      },
      t: makeT(),
    },
  });
  assert.deepEqual(playingStates, [true, false]);
  assert.equal(feedbackLog.at(-1)?.type, 'success');

  const synthFeedback: Array<TestFeedbackState | null> = [];
  const runningStates: boolean[] = [];
  let playedUrl = '';
  await executeTtsProviderTest({
    text: 'Cześć',
    lang: 'pl',
    providerId: 'piper_tts',
    includeAudioPreview: true,
    setFeedbackBeforePlay: true,
    setPlaying: (v) => playingStates.push(v),
    setRunning: (v) => runningStates.push(v),
    setFeedback: (fb) => synthFeedback.push(fb),
    playDataUrl: async (url) => {
      playedUrl = url;
    },
    deps: {
      speakText: () => false,
      synthesizeSpeech: async () => ({
        format: 'wav',
        sample_rate: 22050,
        channels: 1,
        audio_base64: 'UklGRg==',
      }),
      t: makeT(),
    },
  });
  assert.deepEqual(runningStates, [true, false]);
  assert.equal(playedUrl, 'data:audio/wav;base64,UklGRg==');
  assert.equal(synthFeedback.at(-1)?.type, 'success');
});
