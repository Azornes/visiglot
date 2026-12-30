import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

function runMcpSession(rootDir, messages) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.resolve('scripts/visiglot-mcp.mjs'), '--dir', rootDir], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`MCP exited with ${code}: ${stderr}`));
        return;
      }
      const parsed = stdout
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line));
      resolve(parsed);
    });
    for (const msg of messages) {
      child.stdin.write(`${JSON.stringify(msg)}\n`);
    }
    child.stdin.end();
  });
}

test('visiglot-mcp lists projects, applies audiobook & subtitle dispatches, and detects early repair', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-mcp-'));
  try {
    const bookPath = path.join(dir, 'novel.audiobook.json');
    fs.writeFileSync(
      bookPath,
      JSON.stringify({
        metadata: { title: 'Test Novel', language: 'pl' },
        chapters: [
          {
            id: 'ch-1',
            title: 'Rozdzial 1',
            segments: [
              {
                id: 'seg-1',
                text: '100 km',
                spokenTextOverride: null,
                status: 'completed',
                audioFile: 'a.mp3',
                audioDuration: 1.5,
                asrVerificationScore: 0.62,
                takes: [
                  { id: 't1', audioFile: 'a.mp3', audioDuration: 1.5, voiceName: 'V1' },
                  { id: 't2', audioFile: 'b.mp3', audioDuration: 1.7, voiceName: 'V2' },
                ],
              },
            ],
          },
        ],
      })
    );
    const stdPath = path.join(dir, 'clip.stdproj');
    fs.writeFileSync(
      stdPath,
      JSON.stringify({
        target_language: 'pl',
        entries: [
          { index: 0, start_ms: 0, end_ms: 2200, original_text: 'Hello.', translated_text: '', speaker: null, audio_duration: 0.9 },
          { index: 1, start_ms: 2400, end_ms: 5200, original_text: 'World.', translated_text: '', speaker: null, audio_duration: 1.0 },
        ],
      })
    );

    const responses = await runMcpSession(dir, [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_projects', arguments: {} } },
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_audiobook_dispatch_packet', arguments: { filePath: 'novel.audiobook.json' } } },
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'apply_audiobook_dispatch',
          arguments: { filePath: 'novel.audiobook.json', updates: [{ id: 'seg-1', spokenTextOverride: 'sto kilometrów' }] },
        },
      },
      {
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'apply_subtitle_dispatch',
          arguments: {
            filePath: 'clip.stdproj',
            updates: [{ index: 0, translatedText: 'Cześć.' }],
            diarizedTranscript: '[SPEAKER_00] Hello.\n[SPEAKER_00] World.',
          },
        },
      },
      { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'analyze_early_repair', arguments: { filePath: 'clip.stdproj' } } },
      { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'get_audiobook_dispatch_packet', arguments: { filePath: '../outside.json' } } },
      { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'get_audiobook_qa_summary', arguments: { filePath: 'novel.audiobook.json' } } },
      {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'select_audiobook_take', arguments: { filePath: 'novel.audiobook.json', segmentId: 'seg-1', takeIndex: 2 } },
      },
      { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'live_status', arguments: {} } },
    ]);

    assert.equal(responses.find((r) => r.id === 1).result.serverInfo.name, 'visiglot-mcp');
    const toolNames = responses.find((r) => r.id === 2).result.tools.map((t) => t.name);
    assert.equal(toolNames.length, 22);
    for (const expected of [
      'live_list_voices',
      'live_bind_agent_voice',
      'live_list_series',
      'live_save_series',
      'live_update_audiobook_roster',
      'live_queue_control',
    ]) {
      assert.ok(toolNames.includes(expected), `missing MCP tool: ${expected}`);
    }
    const listed = JSON.parse(responses.find((r) => r.id === 3).result.content[0].text);
    assert.equal(listed.projects.length, 2);

    const bookPkt = JSON.parse(responses.find((r) => r.id === 4).result.content[0].text);
    assert.equal(bookPkt.schema, 'visiglot.audiobooks.dispatch.v1');
    assert.equal(bookPkt.items[0].id, 'seg-1');

    const dispatchRes = JSON.parse(responses.find((r) => r.id === 5).result.content[0].text);
    assert.equal(dispatchRes.appliedCount, 1);
    const updatedBook = JSON.parse(fs.readFileSync(bookPath, 'utf8'));
    assert.equal(updatedBook.chapters[0].segments[0].spokenTextOverride, 'sto kilometrów');
    // select_audiobook_take (id: 10) ran after dispatch and restored status to completed
    assert.equal(updatedBook.chapters[0].segments[0].status, 'completed');

    const updatedStd = JSON.parse(fs.readFileSync(stdPath, 'utf8'));
    assert.equal(updatedStd.entries[0].translated_text, 'Cześć.');
    assert.equal(updatedStd.entries[0].speaker, 'SPEAKER_00');
    assert.equal(updatedStd.entries[1].speaker, 'SPEAKER_00');

    const repair = JSON.parse(responses.find((r) => r.id === 7).result.content[0].text);
    assert.equal(repair.candidateCount, 1);

    assert.ok(responses.find((r) => r.id === 8).error.message.includes('escapes'));

    const qa = JSON.parse(responses.find((r) => r.id === 9).result.content[0].text);
    assert.equal(qa.avgAsrPct, 62);
    assert.equal(qa.flaggedCount, 1);

    const switched = JSON.parse(responses.find((r) => r.id === 10).result.content[0].text);
    assert.equal(switched.takeId, 't2');
    const afterTake = JSON.parse(fs.readFileSync(bookPath, 'utf8'));
    assert.equal(afterTake.chapters[0].segments[0].audioFile, 'b.mp3');

    assert.ok(responses.find((r) => r.id === 11).error.message.includes('Live MCP bridge is not running'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
