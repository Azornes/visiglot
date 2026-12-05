import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIO_SAMPLE_EXTENSIONS,
  hasAllowedFileExtension,
  importDroppedManagedFile,
  normalizeAllowedExtensions,
} from './managedFileDrop.ts';

test('normalizeAllowedExtensions and hasAllowedFileExtension validate file extensions case-insensitively', () => {
  assert.deepEqual(normalizeAllowedExtensions(['.WAV', ' mp3 ', '']), ['wav', 'mp3']);
  assert.equal(hasAllowedFileExtension('C:\\Users\\Demo\\hero.WAV', AUDIO_SAMPLE_EXTENSIONS), true);
  assert.equal(hasAllowedFileExtension('/tmp/sample.flac', AUDIO_SAMPLE_EXTENSIONS), true);
  assert.equal(hasAllowedFileExtension('/tmp/notes.txt', AUDIO_SAMPLE_EXTENSIONS), false);
  assert.equal(hasAllowedFileExtension('/tmp/noext', AUDIO_SAMPLE_EXTENSIONS), false);
  assert.equal(hasAllowedFileExtension('/tmp/anything.xyz', []), true);
});

test('importDroppedManagedFile validates extension before invoking backend and returns copied path', async () => {
  let calledArgs: unknown[] = [];

  const badResult = await importDroppedManagedFile({
    sourcePath: 'C:\\Temp\\readme.txt',
    category: 'voices',
    allowedExtensions: AUDIO_SAMPLE_EXTENSIONS,
    importFile: async (...args) => {
      calledArgs = args;
      return 'should-not-run';
    },
  });

  assert.equal(badResult.ok, false);
  assert.equal(calledArgs.length, 0);

  const okResult = await importDroppedManagedFile({
    sourcePath: '  "C:\\Temp\\Voice Sample.WAV"  ',
    category: 'voices',
    allowedExtensions: AUDIO_SAMPLE_EXTENSIONS,
    importFile: async (sourcePath, category, options) => {
      calledArgs = [sourcePath, category, options];
      return 'C:\\AppData\\visiglot\\voices\\Voice Sample.WAV';
    },
  });

  assert.deepEqual(okResult, {
    ok: true,
    path: 'C:\\AppData\\visiglot\\voices\\Voice Sample.WAV',
  });
  assert.deepEqual(calledArgs, [
    'C:\\Temp\\Voice Sample.WAV',
    'voices',
    {
      engineId: undefined,
      allowedExtensions: [...AUDIO_SAMPLE_EXTENSIONS],
    },
  ]);
});

test('importDroppedManagedFile forwards engineId for model category and handles backend errors', async () => {
  let capturedEngineId: string | undefined;

  const modelResult = await importDroppedManagedFile({
    sourcePath: 'D:\\Downloads\\pp_doclayout_s.onnx',
    category: 'model',
    engineId: 'pp_doclayout',
    allowedExtensions: ['onnx'],
    importFile: async (_src, _cat, opts) => {
      capturedEngineId = opts?.engineId;
      return 'D:\\Models\\pp_doclayout\\pp_doclayout_s.onnx';
    },
  });

  assert.equal(capturedEngineId, 'pp_doclayout');
  assert.deepEqual(modelResult, {
    ok: true,
    path: 'D:\\Models\\pp_doclayout\\pp_doclayout_s.onnx',
  });

  const errResult = await importDroppedManagedFile({
    sourcePath: 'D:\\Downloads\\broken.onnx',
    category: 'model',
    engineId: 'pp_doclayout',
    importFile: async () => {
      throw new Error('Disk full');
    },
  });

  assert.deepEqual(errResult, {
    ok: false,
    error: 'Disk full',
  });
});
