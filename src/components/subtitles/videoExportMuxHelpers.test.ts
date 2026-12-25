import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExportDubbedVideoRequest,
  buildSuggestedOutputPath,
  canStreamCopyExternalDubAudio,
  classifyDroppedMediaPath,
  formatMediaBytes,
  formatMediaDuration,
  formatMediaStreamProperties,
  getIncompatibleMp4Streams,
  mapTargetLangToIso639_2,
  swapOutputExtension,
} from './videoExportMuxHelpers.ts';
import type { MediaFileProbeResult } from '../../types/index.ts';

test('classifyDroppedMediaPath distinguishes video, audio, and unknown files', () => {
  assert.equal(classifyDroppedMediaPath('D:\\Movies\\Compostelle.mkv'), 'video');
  assert.equal(classifyDroppedMediaPath('/tmp/clip.MP4'), 'video');
  assert.equal(classifyDroppedMediaPath('D:\\Audio\\dubbed_track.mp3'), 'audio');
  assert.equal(classifyDroppedMediaPath('C:/temp/master.WAV'), 'audio');
  assert.equal(classifyDroppedMediaPath('subtitles.srt'), 'unknown');
});

test('buildSuggestedOutputPath and swapOutputExtension preserve directory separators', () => {
  assert.equal(
    buildSuggestedOutputPath('D:\\Movies\\Compostelle.mkv', 'mkv'),
    'D:\\Movies\\Compostelle.dubbed.mkv'
  );
  assert.equal(
    buildSuggestedOutputPath('/home/user/movie.mp4', 'mp4'),
    '/home/user/movie.dubbed.mp4'
  );
  assert.equal(
    swapOutputExtension('D:\\Movies\\Compostelle.dubbed.mp4', 'mkv'),
    'D:\\Movies\\Compostelle.dubbed.mkv'
  );
});

test('formatMediaBytes, formatMediaDuration, and formatMediaStreamProperties format metadata', () => {
  assert.equal(formatMediaBytes(6 * 1024 * 1024 * 1024), '6.0 GiB');
  assert.equal(formatMediaDuration(5421), '1:30:21');
  assert.equal(formatMediaDuration(95), '1:35');
  assert.equal(
    formatMediaStreamProperties({
      streamIndex: 1,
      typeIndex: 0,
      codecType: 'audio',
      codecName: 'eac3',
      language: 'fr',
      title: 'French',
      sampleRate: 48000,
      channels: 6,
      channelLayout: '5.1',
      isDefault: true,
      isForced: false,
    }),
    '48000 Hz, 6 ch (5.1)'
  );
});

test('getIncompatibleMp4Streams flags kept graphic subtitles only in mp4 container', () => {
  const probe: MediaFileProbeResult = {
    filePath: 'movie.mkv',
    fileName: 'movie.mkv',
    container: 'Matroska',
    sizeBytes: 1000,
    durationSeconds: 120,
    streams: [
      {
        streamIndex: 0,
        typeIndex: 0,
        codecType: 'video',
        codecName: 'h264',
        language: 'und',
        title: '',
        width: 1920,
        height: 1080,
        isDefault: true,
        isForced: false,
      },
      {
        streamIndex: 3,
        typeIndex: 0,
        codecType: 'subtitle',
        codecName: 'hdmv_pgs_subtitle',
        language: 'pl',
        title: 'Polish PGS',
        isDefault: false,
        isForced: false,
      },
    ],
  };
  assert.equal(getIncompatibleMp4Streams(probe, [0, 3], 'mkv').length, 0);
  assert.equal(getIncompatibleMp4Streams(probe, [0, 3], 'mp4').length, 1);
  assert.equal(getIncompatibleMp4Streams(probe, [0], 'mp4').length, 0);
});

test('buildExportDubbedVideoRequest omits project entries when external dub audio is used', () => {
  const externalReq = buildExportDubbedVideoRequest({
    videoPath: 'D:\\film.mkv',
    outputPath: 'D:\\film.dubbed.mkv',
    entries: [
      {
        index: 1,
        start_time: '00:00:01,000',
        end_time: '00:00:03,000',
        start_ms: 1000,
        end_ms: 3000,
        original_text: 'Bonjour',
        translated_text: 'Cześć',
        is_translated: true,
        audio_file: 'clip1.mp3',
      },
    ],
    dubSourceMode: 'external',
    dubAudioPath: 'D:\\dubbed.mp3',
    backgroundAudioPath: 'D:\\stems\\music_sfx.wav',
    audioMixMode: 'duck',
    originalAudioVolume: 0.8,
    duckAttenuationPercent: 85,
    targetOriginalAudioStreamIndex: 1,
    keptStreamIndices: [0, 1, 2],
    dubTrackLanguage: 'pol',
    dubTrackTitle: 'Polski Dubbing',
    defaultAudioTrack: 'dub',
    defaultSubtitleStreamIndex: null,
    preserveSurroundChannels: true,
    smartPlacement: true,
    normalizeLoudness: false,
    targetLufs: -16,
    normalizePerClip: false,
    clipFadeMs: 15,
    maxSpeedup: 6.5,
    allowTailOverlap: true,
  });

  assert.equal(externalReq.dubAudioPath, 'D:\\dubbed.mp3');
  assert.equal(externalReq.backgroundAudioPath, 'D:\\stems\\music_sfx.wav');
  assert.equal(externalReq.entries.length, 0);
  assert.equal(externalReq.targetOriginalAudioStreamIndex, 1);
  assert.equal(externalReq.duckAttenuationPercent, 85);
  assert.deepEqual(externalReq.keptStreamIndices, [0, 1, 2]);
  assert.equal(externalReq.dubTrackDefault, true);
  assert.equal(externalReq.preserveSurroundChannels, true);
  assert.equal(externalReq.maxSpeedup, 6.5);
  assert.equal(externalReq.allowTailOverlap, true);
  assert.equal(mapTargetLangToIso639_2('pl'), 'pol');
  assert.equal(mapTargetLangToIso639_2('en-US'), 'eng');
  assert.equal(canStreamCopyExternalDubAudio('dubbed.mp3', 'mkv'), true);
  assert.equal(canStreamCopyExternalDubAudio('dubbed.flac', 'mkv'), true);
  assert.equal(canStreamCopyExternalDubAudio('dubbed.flac', 'mp4'), false);
  assert.equal(canStreamCopyExternalDubAudio('dubbed.m4a', 'mp4'), true);
});
