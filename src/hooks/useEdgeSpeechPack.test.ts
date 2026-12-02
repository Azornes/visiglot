import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkEdgePackWithFeedback,
  installEdgePackWithFeedback,
  type EdgeSpeechPackDeps,
} from './useEdgeSpeechPack.ts';

function makeT() {
  return (key: string, opts?: Record<string, unknown>) =>
    opts ? `${key}:${JSON.stringify(opts)}` : key;
}

test('checkEdgePackWithFeedback handles unsupported language, statuses, and errors', async () => {
  const t = makeT();
  const deps: EdgeSpeechPackDeps = {
    isLanguageSupported: (lang) => lang !== 'xx-XX',
    checkStatus: async (lang) => (lang === 'en-US' ? 'available' : 'downloadable'),
    installModel: async () => ({ success: true, message: 'ok' }),
  };

  const unsupported = await checkEdgePackWithFeedback({
    lang: 'xx-XX',
    quality: 'dictation',
    deps,
    t,
  });
  assert.equal(unsupported.status, 'unavailable');
  assert.match(unsupported.feedback, /settings\.edgeLangUnsupported/);

  const available = await checkEdgePackWithFeedback({
    lang: 'en-US',
    quality: 'dictation',
    deps,
    t,
  });
  assert.equal(available.status, 'available');
  assert.match(available.feedback, /settings\.edgeModelAvailable/);

  const downloadable = await checkEdgePackWithFeedback({
    lang: 'pl-PL',
    quality: 'command',
    deps,
    t,
  });
  assert.equal(downloadable.status, 'downloadable');
  assert.match(downloadable.feedback, /settings\.edgeModelDownloadable/);

  const failingDeps: EdgeSpeechPackDeps = {
    ...deps,
    checkStatus: async () => {
      throw new Error('SpeechRec unavailable');
    },
  };
  const errored = await checkEdgePackWithFeedback({
    lang: 'en-US',
    quality: 'dictation',
    deps: failingDeps,
    t,
  });
  assert.equal(errored.status, null);
  assert.match(errored.feedback, /settings\.edgeStatusCheckError/);
});

test('installEdgePackWithFeedback maps success, failure, and exceptions', async () => {
  const t = makeT();

  const okRes = await installEdgePackWithFeedback({
    lang: 'pl-PL',
    quality: 'dictation',
    deps: {
      checkStatus: async () => 'available',
      installModel: async () => ({ success: true, message: 'Installed pack' }),
    },
    t,
  });
  assert.equal(okRes.success, true);
  assert.equal(okRes.status, 'available');
  assert.equal(okRes.message, 'Installed pack');

  const failRes = await installEdgePackWithFeedback({
    lang: 'pl-PL',
    quality: 'dictation',
    deps: {
      checkStatus: async () => 'downloadable',
      installModel: async () => ({ success: false, message: 'Download rejected' }),
    },
    t,
  });
  assert.equal(failRes.success, false);
  assert.equal(failRes.status, undefined);
  assert.equal(failRes.message, 'Download rejected');

  const errRes = await installEdgePackWithFeedback({
    lang: 'pl-PL',
    quality: 'dictation',
    deps: {
      checkStatus: async () => 'downloadable',
      installModel: async () => {
        throw new Error('offline');
      },
    },
    t,
    errorKey: 'ocr.middleCard.edgePackInstallError',
  });
  assert.equal(errRes.success, false);
  assert.match(errRes.message, /ocr\.middleCard\.edgePackInstallError/);
});
