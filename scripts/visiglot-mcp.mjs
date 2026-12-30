#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

function detectDefaultVisiglotDir() {
  const candidates = [];
  if (process.platform === 'win32' && process.env.APPDATA) {
    candidates.push(
      path.join(process.env.APPDATA, 'com.visiglot.app'),
      path.join(process.env.APPDATA, 'visiglot')
    );
  } else if (process.platform === 'darwin') {
    const base = path.join(os.homedir(), 'Library', 'Application Support');
    candidates.push(path.join(base, 'com.visiglot.app'), path.join(base, 'visiglot'));
  } else {
    const xdg = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
    candidates.push(path.join(xdg, 'com.visiglot.app'), path.join(xdg, 'visiglot'));
  }
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'audiobooks')) || fs.existsSync(dir)) {
      return dir;
    }
  }
  return process.cwd();
}

function parseArgs(argv) {
  let rootDir = process.env.VISIGLOT_DATA_DIR || '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dir' && argv[i + 1]) {
      rootDir = argv[i + 1];
      i += 1;
    }
  }
  return path.resolve(rootDir || detectDefaultVisiglotDir());
}

const ROOT_DIR = parseArgs(process.argv.slice(2));
const SKIP_DIRS = new Set(['node_modules', '.git', 'target', 'dist', '.playwright-cli']);

function resolveSafePath(inputPath) {
  if (typeof inputPath !== 'string' || !inputPath.trim()) {
    throw new Error('Path is required');
  }
  const resolved = path.isAbsolute(inputPath)
    ? path.resolve(inputPath)
    : path.resolve(ROOT_DIR, inputPath);
  const rel = path.relative(ROOT_DIR, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path escapes configured root directory: ${inputPath}`);
  }
  return resolved;
}

function readJsonFile(filePath) {
  const safe = resolveSafePath(filePath);
  if (!fs.existsSync(safe)) {
    throw new Error(`File not found: ${filePath}`);
  }
  return { safe, data: JSON.parse(fs.readFileSync(safe, 'utf8')) };
}

function writeJsonAtomic(safePath, data) {
  const tmpPath = `${safePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, safePath);
}

function scanProjectFiles(dir, depth = 0, out = []) {
  if (depth > 3 || !fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        scanProjectFiles(path.join(dir, entry.name), depth + 1, out);
      }
      continue;
    }
    const lower = entry.name.toLowerCase();
    if (lower.endsWith('.audiobook.json') || lower.endsWith('.stdproj')) {
      const full = path.join(dir, entry.name);
      const stat = fs.statSync(full);
      out.push({
        path: path.relative(ROOT_DIR, full).replace(/\\/g, '/'),
        kind: lower.endsWith('.stdproj') ? 'dubbing' : 'audiobook',
        sizeBytes: stat.size,
        updatedAt: stat.mtime.toISOString(),
      });
    }
  }
  return out;
}

function parseDiarizedLines(raw) {
  const results = [];
  for (const rawLine of String(raw || '').replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const bracket = /^\[([A-Za-z0-9 _.-]{1,32})\]\s*(.+)$/.exec(line);
    if (bracket) {
      results.push({ speaker: bracket[1].trim(), text: bracket[2].trim() });
      continue;
    }
    const colon = /^(SPEAKER[ _-]?\d+|Speaker[ _-]?\d+)\s*:\s*(.+)$/i.exec(line);
    if (colon) {
      results.push({ speaker: colon[1].trim(), text: colon[2].trim() });
      continue;
    }
    results.push({ speaker: null, text: line });
  }
  return results;
}

function analyzeEarlyRepair(entries, minShortfallMs = 1000, minShortfallPct = 20, minChildSpanMs = 800) {
  const blocks = [];
  let current = null;
  for (const entry of entries) {
    const text = (entry.translated_text || entry.original_text || '').trim();
    if (!text) continue;
    const speaker = (entry.speaker || '').trim() || null;
    const gapMs = current ? Math.max(0, (entry.start_ms || 0) - current.endMs) : 0;
    const sameSpeaker = !current || current.speaker === speaker;
    const projectedChars = current ? current.chars + 1 + text.length : text.length;
    if (current && sameSpeaker && gapMs <= 700 && projectedChars <= 360) {
      current.indices.push(entry.index);
      current.endMs = Math.max(current.endMs, entry.end_ms || 0);
      current.chars = projectedChars;
      current.audioMs += Math.round((entry.audio_duration || 0) * 1000);
    } else {
      if (current) blocks.push(current);
      current = {
        speaker,
        indices: [entry.index],
        startMs: entry.start_ms || 0,
        endMs: entry.end_ms || 0,
        chars: text.length,
        audioMs: Math.round((entry.audio_duration || 0) * 1000),
      };
    }
  }
  if (current) blocks.push(current);

  const candidates = [];
  for (const b of blocks) {
    if (b.indices.length < 2 || b.audioMs <= 0) continue;
    const slotMs = Math.max(0, b.endMs - b.startMs);
    if (slotMs < minChildSpanMs * 2) continue;
    const shortfallMs = slotMs - b.audioMs;
    const shortfallPct = slotMs > 0 ? Math.round((shortfallMs / slotMs) * 100) : 0;
    if (shortfallMs >= minShortfallMs && shortfallPct >= minShortfallPct) {
      candidates.push({
        entryIndices: b.indices,
        speaker: b.speaker,
        slotMs,
        audioMs: b.audioMs,
        shortfallMs,
        shortfallPct,
      });
    }
  }
  return candidates;
}

const TOOLS = [
  {
    name: 'list_projects',
    description: 'List Visiglot audiobook (*.audiobook.json) and dubbing (*.stdproj) project files inside the configured workspace root.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_audiobook_dispatch_packet',
    description: 'Build a passive visiglot.audiobooks.dispatch.v1 JSON packet for a chapter or whole audiobook project.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Path to .audiobook.json relative to root dir' },
        task: { type: 'string', enum: ['tts_optimize', 'cleanup', 'polish'] },
        chapterId: { type: 'string', description: 'Optional chapter ID filter' },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'apply_audiobook_dispatch',
    description: 'Atomically apply updated spokenTextOverride or text values to segments in an .audiobook.json file.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string' },
        updates: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              spokenTextOverride: { type: 'string' },
              text: { type: 'string' },
            },
            required: ['id'],
          },
        },
      },
      required: ['filePath', 'updates'],
    },
  },
  {
    name: 'get_subtitle_dispatch_packet',
    description: 'Build a passive visiglot.subtitles.dispatch.v1 JSON packet from a .stdproj dubbing project.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Path to .stdproj relative to root dir' },
        task: { type: 'string', enum: ['translate', 'correct', 'tts_optimize'] },
        targetLanguage: { type: 'string' },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'apply_subtitle_dispatch',
    description: 'Atomically apply translatedText updates and/or MOSS diarized speaker tags to a .stdproj file.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string' },
        updates: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              index: { type: 'number' },
              translatedText: { type: 'string' },
              speaker: { type: 'string' },
            },
            required: ['index'],
          },
        },
        diarizedTranscript: {
          type: 'string',
          description: 'Optional speaker-tagged transcript ("[SPEAKER_00] Line" per line)',
        },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'analyze_early_repair',
    description: 'Inspect a .stdproj file and detect multi-cue speech blocks finishing significantly before their window ends.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string' },
        minShortfallMs: { type: 'number' },
        minShortfallPct: { type: 'number' },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'live_status',
    description: 'Query the running Visiglot desktop Live MCP bridge (127.0.0.1 via mcp-live.json).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'live_list_projects',
    description: 'List audiobook projects registered in the running Visiglot desktop app.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'live_restart_audiocpp',
    description: 'Gracefully restart the active audio.cpp worker inside the running Visiglot app to free VRAM.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'live_regenerate_segment',
    description: 'Trigger live TTS regeneration for a single audiobook segment inside the running Visiglot app.',
    inputSchema: {
      type: 'object',
      properties: {
        request: {
          type: 'object',
          description: 'AudiobookGenerateSegmentRequest JSON payload',
        },
      },
      required: ['request'],
    },
  },
  {
    name: 'live_separate_stems',
    description: 'Separate soundtrack into music/SFX/speech or vocal/accompaniment stems via the running Visiglot Live MCP bridge.',
    inputSchema: {
      type: 'object',
      properties: {
        audioPath: { type: 'string' },
        modelId: { type: 'string' },
      },
      required: ['audioPath', 'modelId'],
    },
  },
  {
    name: 'live_audiobook_qa_summary',
    description: 'Compute live audiobook QA summary and DSP/ASR flags through the running Visiglot Live MCP bridge.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'object' },
        minAsrScore: { type: 'number' },
      },
      required: ['project'],
    },
  },
  {
    name: 'live_export_audiobook',
    description: 'Trigger audiobook export through the running Visiglot Live MCP bridge.',
    inputSchema: {
      type: 'object',
      properties: {
        request: { type: 'object' },
      },
      required: ['request'],
    },
  },
  {
    name: 'live_list_voices',
    description: 'List voice profiles (with AI/consent metadata) and per-agent voice bindings from the running Visiglot app.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'live_bind_agent_voice',
    description: 'Bind (or unbind with empty voiceProfileId) a specific MCP agentId to a Visiglot voice profile.',
    inputSchema: {
      type: 'object',
      properties: {
        agentId: { type: 'string' },
        voiceProfileId: { type: 'string' },
      },
      required: ['agentId'],
    },
  },
  {
    name: 'live_list_series',
    description: 'List persistent cross-book series character rosters in the running Visiglot app.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'live_save_series',
    description: 'Save or update a persistent cross-book series character roster.',
    inputSchema: {
      type: 'object',
      properties: {
        roster: { type: 'object' },
      },
      required: ['roster'],
    },
  },
  {
    name: 'live_update_audiobook_roster',
    description: 'Atomically update the character roster (and optional seriesId) on an audiobook project via the Live MCP bridge.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        seriesId: { type: 'string' },
        characters: { type: 'array', items: { type: 'object' } },
      },
      required: ['projectId', 'characters'],
    },
  },
  {
    name: 'live_queue_control',
    description: 'Broadcast pause, resume, or cancel control events to the running Visiglot audiobook queue over SSE.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['pause', 'resume', 'cancel'] },
      },
      required: ['action'],
    },
  },
  {
    name: 'live_regenerate_dub_row',
    description: 'Regenerate a single dubbing subtitle row inside the running Visiglot app.',
    inputSchema: {
      type: 'object',
      properties: {
        entry: { type: 'object' },
        settings: { type: 'object' },
      },
      required: ['entry', 'settings'],
    },
  },
  {
    name: 'get_audiobook_qa_summary',
    description: 'Summarize audiobook readiness, average ASR score %, and flagged segments (failed, quality warnings, or ASR < 78%).',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Path to .audiobook.json relative to root dir' },
        minAsrScore: { type: 'number', description: 'Optional minimum ASR similarity threshold (default 0.78)' },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'select_audiobook_take',
    description: 'Switch the active audio take on a segment inside an .audiobook.json file by takeId or 1-based takeIndex.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Path to .audiobook.json relative to root dir' },
        segmentId: { type: 'string' },
        takeId: { type: 'string' },
        takeIndex: { type: 'number', description: '1-based index into segment.takes' },
      },
      required: ['filePath', 'segmentId'],
    },
  },
];

function callTool(name, args = {}) {
  switch (name) {
    case 'list_projects': {
      return { rootDir: ROOT_DIR, projects: scanProjectFiles(ROOT_DIR) };
    }
    case 'get_audiobook_dispatch_packet': {
      const { data } = readJsonFile(args.filePath);
      const chapters = Array.isArray(data.chapters) ? data.chapters : [];
      const filtered = args.chapterId
        ? chapters.filter((c) => c.id === args.chapterId)
        : chapters;
      const items = [];
      for (const ch of filtered) {
        for (const seg of Array.isArray(ch.segments) ? ch.segments : []) {
          items.push({
            id: seg.id,
            chapterId: ch.id,
            chapterTitle: ch.title,
            speaker: seg.speaker ?? null,
            text: seg.text,
            spokenTextOverride: seg.spokenTextOverride ?? null,
          });
        }
      }
      return {
        schema: 'visiglot.audiobooks.dispatch.v1',
        task: args.task || 'tts_optimize',
        language: data.metadata?.language || 'pl',
        title: data.metadata?.title || '',
        items,
      };
    }
    case 'apply_audiobook_dispatch': {
      const { safe, data } = readJsonFile(args.filePath);
      const updates = Array.isArray(args.updates) ? args.updates : [];
      const byId = new Map(updates.filter((u) => u && typeof u.id === 'string').map((u) => [u.id, u]));
      let appliedCount = 0;
      for (const ch of Array.isArray(data.chapters) ? data.chapters : []) {
        for (const seg of Array.isArray(ch.segments) ? ch.segments : []) {
          const patch = byId.get(seg.id);
          if (!patch) continue;
          let changed = false;
          if (typeof patch.spokenTextOverride === 'string') {
            seg.spokenTextOverride = patch.spokenTextOverride;
            changed = true;
          }
          if (typeof patch.text === 'string' && patch.text.trim()) {
            seg.text = patch.text;
            changed = true;
          }
          if (changed) {
            if (seg.status === 'completed') seg.status = 'pending';
            appliedCount += 1;
          }
        }
      }
      data.updatedAt = new Date().toISOString();
      writeJsonAtomic(safe, data);
      return { appliedCount, filePath: args.filePath };
    }
    case 'get_subtitle_dispatch_packet': {
      const { data } = readJsonFile(args.filePath);
      const entries = Array.isArray(data.entries) ? data.entries : [];
      return {
        schema: 'visiglot.subtitles.dispatch.v1',
        task: args.task || 'translate',
        targetLanguage: args.targetLanguage || data.target_language || 'pl',
        items: entries.map((e) => ({
          index: e.index,
          speaker: e.speaker ?? null,
          originalText: e.original_text || '',
          translatedText: e.translated_text || '',
        })),
      };
    }
    case 'apply_subtitle_dispatch': {
      const { safe, data } = readJsonFile(args.filePath);
      const entries = Array.isArray(data.entries) ? data.entries : [];
      let appliedCount = 0;

      if (Array.isArray(args.updates)) {
        const byIndex = new Map(
          args.updates.filter((u) => u && typeof u.index === 'number').map((u) => [u.index, u])
        );
        for (const entry of entries) {
          const patch = byIndex.get(entry.index);
          if (!patch) continue;
          let changed = false;
          if (typeof patch.translatedText === 'string' && patch.translatedText.trim()) {
            entry.translated_text = patch.translatedText.trim();
            entry.is_translated = true;
            entry.is_edited = true;
            changed = true;
          }
          if (typeof patch.speaker === 'string' && patch.speaker.trim()) {
            entry.speaker = patch.speaker.trim();
            changed = true;
          }
          if (changed) appliedCount += 1;
        }
      }

      if (typeof args.diarizedTranscript === 'string' && args.diarizedTranscript.trim()) {
        const parsed = parseDiarizedLines(args.diarizedTranscript);
        for (let i = 0; i < entries.length && i < parsed.length; i++) {
          if (parsed[i].speaker) {
            entries[i].speaker = parsed[i].speaker;
            appliedCount += 1;
          }
        }
      }

      data.entries = entries;
      writeJsonAtomic(safe, data);
      return { appliedCount, filePath: args.filePath };
    }
    case 'analyze_early_repair': {
      const { data } = readJsonFile(args.filePath);
      const entries = Array.isArray(data.entries) ? data.entries : [];
      const candidates = analyzeEarlyRepair(
        entries,
        typeof args.minShortfallMs === 'number' ? args.minShortfallMs : 1000,
        typeof args.minShortfallPct === 'number' ? args.minShortfallPct : 20
      );
      return { filePath: args.filePath, candidateCount: candidates.length, candidates };
    }
    case 'get_audiobook_qa_summary': {
      const { data } = readJsonFile(args.filePath);
      const threshold = typeof args.minAsrScore === 'number' ? args.minAsrScore : 0.78;
      const chapters = Array.isArray(data.chapters) ? data.chapters : [];
      let totalSegments = 0;
      let readyCount = 0;
      let failedCount = 0;
      let warningCount = 0;
      let scoredCount = 0;
      let scoreSum = 0;
      const flagged = [];
      for (const ch of chapters) {
        for (const seg of Array.isArray(ch.segments) ? ch.segments : []) {
          totalSegments += 1;
          const isReady = seg.status === 'completed' && Boolean(seg.audioFile);
          if (isReady) readyCount += 1;
          const isFailed = seg.status === 'failed' || Boolean(seg.error);
          if (isFailed) failedCount += 1;
          const isWarn = seg.audioQuality === 'warning' || seg.audioQuality === 'critical';
          if (isWarn) warningCount += 1;
          const hasScore = typeof seg.asrVerificationScore === 'number' && Number.isFinite(seg.asrVerificationScore);
          const isLowAsr = hasScore && seg.asrVerificationScore < threshold;
          if (hasScore) {
            scoredCount += 1;
            scoreSum += seg.asrVerificationScore;
          }
          if (isFailed || isWarn || isLowAsr) {
            flagged.push({
              id: seg.id,
              chapterId: ch.id,
              status: seg.status,
              audioQuality: seg.audioQuality ?? null,
              asrVerificationScore: hasScore ? seg.asrVerificationScore : null,
            });
          }
        }
      }
      return {
        filePath: args.filePath,
        chapterCount: chapters.length,
        totalSegments,
        readyCount,
        missingCount: totalSegments - readyCount,
        failedCount,
        warningCount,
        scoredCount,
        avgAsrPct: scoredCount > 0 ? Math.round((scoreSum / scoredCount) * 100) : null,
        flaggedCount: flagged.length,
        flagged,
      };
    }
    case 'select_audiobook_take': {
      const { safe, data } = readJsonFile(args.filePath);
      const chapters = Array.isArray(data.chapters) ? data.chapters : [];
      let selected = null;
      for (const ch of chapters) {
        for (const seg of Array.isArray(ch.segments) ? ch.segments : []) {
          if (seg.id !== args.segmentId) continue;
          const takes = Array.isArray(seg.takes) ? seg.takes : [];
          let target = null;
          if (typeof args.takeId === 'string' && args.takeId.trim()) {
            target = takes.find((t) => t.id === args.takeId.trim()) || null;
          } else if (typeof args.takeIndex === 'number' && Number.isInteger(args.takeIndex) && args.takeIndex >= 1) {
            target = takes[args.takeIndex - 1] || null;
          }
          if (!target) {
            throw new Error(`Take not found on segment ${args.segmentId}`);
          }
          seg.audioFile = target.audioFile;
          if (typeof target.audioDuration === 'number') seg.audioDuration = target.audioDuration;
          if (target.voiceName) seg.voiceName = target.voiceName;
          seg.status = 'completed';
          seg.error = null;
          selected = { segmentId: seg.id, takeId: target.id, audioFile: target.audioFile };
        }
      }
      if (!selected) {
        throw new Error(`Segment not found: ${args.segmentId}`);
      }
      data.updatedAt = new Date().toISOString();
      writeJsonAtomic(safe, data);
      return { filePath: args.filePath, ...selected };
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function sendResponse(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

async function callLiveBridge(method, route, body) {
  const statePath = path.join(ROOT_DIR, 'mcp-live.json');
  if (!fs.existsSync(statePath)) {
    throw new Error('Live MCP bridge is not running. Enable it in Settings -> General -> Live MCP bridge.');
  }
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const port = Number(state?.port);
  const token = String(state?.token || '');
  if (!port || !token) {
    throw new Error('Invalid mcp-live.json metadata.');
  }
  const url = `http://127.0.0.1:${port}${route}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await res.json();
  if (!res.ok) {
    throw new Error(payload?.error || `Live bridge HTTP ${res.status}`);
  }
  return payload;
}

async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;

  // Notifications have no id and expect no response
  if (id === undefined || id === null) return;

  try {
    if (method === 'initialize') {
      sendResponse({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'visiglot-mcp', version: '1.0.0' },
        },
      });
    } else if (method === 'tools/list') {
      sendResponse({
        jsonrpc: '2.0',
        id,
        result: { tools: TOOLS },
      });
    } else if (method === 'tools/call') {
      const name = params?.name;
      const args = params?.arguments;
      const result =
        name === 'live_status'
          ? await callLiveBridge('GET', '/status')
          : name === 'live_list_projects'
            ? await callLiveBridge('GET', '/projects')
            : name === 'live_restart_audiocpp'
              ? await callLiveBridge('POST', '/audiocpp/restart')
              : name === 'live_regenerate_segment'
                ? await callLiveBridge('POST', '/audiobook/regenerate', args?.request)
                : name === 'live_separate_stems'
                  ? await callLiveBridge('POST', '/dubbing/separate-stems', args)
                  : name === 'live_audiobook_qa_summary'
                    ? await callLiveBridge('POST', '/audiobook/qa-summary', args)
                    : name === 'live_export_audiobook'
                      ? await callLiveBridge('POST', '/audiobook/export', args?.request)
                      : name === 'live_regenerate_dub_row'
                        ? await callLiveBridge('POST', '/dubbing/regenerate-row', args)
                        : name === 'live_list_voices'
                          ? await callLiveBridge('GET', '/voices')
                          : name === 'live_bind_agent_voice'
                            ? await callLiveBridge('POST', '/voices/bind-agent', args)
                            : name === 'live_list_series'
                              ? await callLiveBridge('GET', '/audiobook/series')
                              : name === 'live_save_series'
                                ? await callLiveBridge('POST', '/audiobook/series', args?.roster)
                                : name === 'live_update_audiobook_roster'
                                  ? await callLiveBridge('POST', '/audiobook/roster', args)
                                  : name === 'live_queue_control'
                                    ? await callLiveBridge('POST', '/audiobook/queue/control', args)
                                    : callTool(name, args);
      sendResponse({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        },
      });
    } else if (method === 'ping') {
      sendResponse({ jsonrpc: '2.0', id, result: {} });
    } else {
      sendResponse({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    }
  } catch (err) {
    sendResponse({
      jsonrpc: '2.0',
      id,
      error: { code: -32000, message: err instanceof Error ? err.message : String(err) },
    });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    void handleMessage(JSON.parse(trimmed));
  } catch (err) {
    sendResponse({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: `Parse error: ${String(err)}` },
    });
  }
});
