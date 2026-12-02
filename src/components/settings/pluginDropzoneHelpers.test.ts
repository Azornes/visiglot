import test from 'node:test';
import assert from 'node:assert/strict';
import { processPluginDropEntries } from './pluginDropzoneHelpers.ts';

test('processPluginDropEntries handles .json configs, .dll/.js installs, and unsupported files uniformly', async () => {
  const installedCalls: Array<{ fileName: string; hasBytes: boolean; localPath?: string }> = [];
  const infos: string[] = [];
  const errorsLogged: Array<{ msg: string; details: string }> = [];

  const result = await processPluginDropEntries(
    [
      {
        fileName: 'backup.JSON',
        readText: async () => '{"k":1}',
      },
      {
        fileName: 'my_ocr.js',
        readText: async () => '',
        readBytes: async () => [1, 2, 3],
      },
      {
        fileName: 'native_plugin.dll',
        localPath: 'C:\\plugins\\native_plugin.dll',
        readText: async () => '',
      },
      {
        fileName: 'notes.txt',
        readText: async () => '',
      },
      {
        fileName: 'broken.js',
        readText: async () => '',
        readBytes: async () => [9],
      },
    ],
    {
      applyConfigJsonText: (_name, text) => (text === '{"k":1}' ? 2 : 0),
      installPluginFile: async (fileName, fileBytes, localPath) => {
        if (fileName === 'broken.js') {
          throw new Error('bad script');
        }
        installedCalls.push({ fileName, hasBytes: Boolean(fileBytes), localPath });
        return { file_name: fileName, destination_path: `/ext/${fileName}` };
      },
      unsupportedExtensionError: (name) => `${name}: unsupported`,
      logInfo: (msg) => infos.push(msg),
      logError: (msg, details) => errorsLogged.push({ msg, details }),
    }
  );

  assert.equal(result.importedConfigsCount, 2);
  assert.deepEqual(result.installedNames, ['my_ocr.js', 'native_plugin.dll']);
  assert.deepEqual(result.errors, ['notes.txt: unsupported', 'broken.js: bad script']);
  assert.deepEqual(installedCalls, [
    { fileName: 'my_ocr.js', hasBytes: true, localPath: undefined },
    { fileName: 'native_plugin.dll', hasBytes: false, localPath: 'C:\\plugins\\native_plugin.dll' },
  ]);
  assert.equal(infos.length, 2);
  assert.deepEqual(errorsLogged, [{ msg: 'Plugin installation failed: broken.js', details: 'bad script' }]);
});

test('processPluginDropEntries captures JSON read failures without aborting remaining entries', async () => {
  const result = await processPluginDropEntries(
    [
      {
        fileName: 'missing.json',
        readText: async () => {
          throw new Error('ENOENT');
        },
      },
      {
        fileName: 'ok.js',
        readText: async () => '',
        readBytes: async () => [42],
      },
    ],
    {
      applyConfigJsonText: () => 0,
      installPluginFile: async (fileName) => ({ file_name: fileName, destination_path: `/ext/${fileName}` }),
      unsupportedExtensionError: (name) => name,
      logInfo: () => {},
      logError: () => {},
    }
  );

  assert.deepEqual(result.installedNames, ['ok.js']);
  assert.deepEqual(result.errors, ['missing.json: ENOENT']);
});
