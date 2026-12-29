#!/usr/bin/env node
/**
 * Real Windows Desktop E2E Suite (Tauri 2 + WebView2 via CDP).
 *
 * Launches the compiled `visiglot.exe`, attaches over the Chrome DevTools Protocol
 * (`http://127.0.0.1:<CDP_PORT>/json/list` + Node 22 built-in `WebSocket`), and
 * verifies:
 *   - Real WebView2 AppShell boot (non-polyfill, window.__TAURI_INTERNALS__ present)
 *   - Strict CSP hygiene (0 inline <script> blocks)
 *   - Real Rust IPC health (`get_system_diagnostics`, `get_settings`, OCR/translator/plugin registries)
 *   - Real Settings persistence round-trip (`save_settings` -> `get_settings` -> restore)
 *   - Real Subtitle import & export round-trip (`.srt` -> `load_subtitles` -> `export_subtitles` `.ass`/`.vtt`)
 *   - Real Audiobook import & library CRUD round-trip (`import_audiobook_source` -> list -> load -> delete)
 *   - Real WebView2 tab navigation sweep across all main views with 0 uncaught JS exceptions
 *   - Real local mock HTTP LLM & dynamic QuickJS translation (`fetch_llm_models`, `test_llm_connection`, `translate_text`, `translate_subtitle_chunk` via `dynamic:hy_mt3`)
 *   - Real audio DSP & FFmpeg dubbing export (`get_audio_waveform_peaks`, `export_dubbed_audio` WAV + MP3, `probe_media_streams`)
 *   - Real secondary WebView2 windows (`game-hud`, `dictation-overlay`) over CDP
 *   - Screenshot capture (`Page.captureScreenshot`)
 *
 * Zero extra npm dependencies and zero `tauri-driver` / `msedgedriver` version drift.
 *
 * Usage:
 *   node scripts/e2e-desktop-smoke.mjs
 *   node scripts/e2e-desktop-smoke.mjs --exe=target/release/visiglot.exe
 *
 * Note: On elevated Windows runners (WebView2 150+), set the scoped per-executable
 * policy `HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments`
 * value `visiglot.exe` = `--remote-debugging-port=9222 ...` before launching and
 * remove it afterwards (handled automatically by `.github/workflows/e2e-desktop.yml`).
 *
 * Env:
 *   E2E_TAURI_EXE          Optional path to compiled Visiglot executable
 *   E2E_SCREENSHOT_PATH    Optional output PNG path for screenshot
 *   E2E_CDP_PORT           Optional CDP port (default 9222)
 *   E2E_APP_LOG_PATH       Optional file path for captured stdout/stderr
 *   E2E_REQUIRE_FFMPEG     Set to '1' to fail if ffmpeg/ffprobe are unavailable
 */

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const CDP_PORT = Number(process.env.E2E_CDP_PORT || 9222);
const CDP_URL = `http://127.0.0.1:${CDP_PORT}`;
const SCREENSHOT_PATH = process.env.E2E_SCREENSHOT_PATH || '';
const APP_LOG_PATH = process.env.E2E_APP_LOG_PATH || '';
const MAX_LAUNCH_ATTEMPTS = 2;
const TARGET_WAIT_TIMEOUT_MS = 90000;

function resolveAppExecutable(argv) {
  for (const arg of argv) {
    if (arg.startsWith('--exe=')) {
      const candidate = path.resolve(arg.slice('--exe='.length));
      if (!fs.existsSync(candidate)) {
        throw new Error(`Specified executable does not exist: ${candidate}`);
      }
      return candidate;
    }
  }
  if (process.env.E2E_TAURI_EXE) {
    const candidate = path.resolve(process.env.E2E_TAURI_EXE);
    if (!fs.existsSync(candidate)) {
      throw new Error(`E2E_TAURI_EXE does not exist: ${candidate}`);
    }
    return candidate;
  }
  const candidates = [
    path.resolve('target/release/visiglot.exe'),
    path.resolve('src-tauri/target/release/visiglot.exe'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(
    `Could not locate compiled visiglot.exe. Checked: ${candidates.join(', ')}. Build first with: npm run tauri build -- --no-bundle`
  );
}

async function dumpCdpDiagnostics() {
  for (const endpoint of ['/json/version', '/json/list']) {
    try {
      const res = await fetch(`${CDP_URL}${endpoint}`);
      const text = await res.text();
      console.warn(`[CDP diag] ${endpoint} (${res.status}): ${text.slice(0, 800)}`);
    } catch (err) {
      console.warn(
        `[CDP diag] ${endpoint} unreachable: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
}

async function waitForMainCdpTarget(appProcess, timeoutMs = TARGET_WAIT_TIMEOUT_MS) {
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  let lastError = '';
  let lastLogAt = startedAt;
  let fallbackTarget = null;
  let fallbackSeenAt = 0;

  while (Date.now() < deadline) {
    if (appProcess.exitCode !== null) {
      throw new Error(`visiglot.exe exited early with code ${appProcess.exitCode}`);
    }
    try {
      const res = await fetch(`${CDP_URL}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        const pageTargets = Array.isArray(targets)
          ? targets.filter(
              (t) =>
                t &&
                t.type === 'page' &&
                typeof t.webSocketDebuggerUrl === 'string' &&
                typeof t.url === 'string' &&
                !t.url.includes('?window=')
            )
          : [];
        const loadedTarget = pageTargets.find((t) => t.url !== 'about:blank' && t.url.length > 0);
        if (loadedTarget) return loadedTarget;
        if (pageTargets.length > 0) {
          if (!fallbackTarget) {
            fallbackTarget = pageTargets[0];
            fallbackSeenAt = Date.now();
          } else if (Date.now() - fallbackSeenAt >= 4000) {
            return fallbackTarget;
          }
        }
        lastError = `CDP alive but main page target not ready yet (targets=${Array.isArray(targets) ? targets.length : 0})`;
      } else {
        lastError = `HTTP ${res.status} from ${CDP_URL}/json/list`;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    if (Date.now() - lastLogAt >= 10000) {
      const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
      console.log(`   ...waiting for WebView2 main target (${elapsedSec}s): ${lastError}`);
      lastLogAt = Date.now();
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  await dumpCdpDiagnostics();
  throw new Error(`Timed out waiting for WebView2 CDP main target on ${CDP_URL}: ${lastError}`);
}

async function waitForCdpTargetByUrl(urlFragment, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${CDP_URL}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        const match = Array.isArray(targets)
          ? targets.find(
              (t) =>
                t &&
                t.type === 'page' &&
                typeof t.webSocketDebuggerUrl === 'string' &&
                typeof t.url === 'string' &&
                t.url.includes(urlFragment)
            )
          : null;
        if (match) return match;
        lastError = `Target matching '${urlFragment}' not found yet (targets=${Array.isArray(targets) ? targets.length : 0})`;
      } else {
        lastError = `HTTP ${res.status} from ${CDP_URL}/json/list`;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  await dumpCdpDiagnostics();
  throw new Error(`Timed out waiting for WebView2 CDP target '${urlFragment}': ${lastError}`);
}

async function createMockLlmServer() {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8');
      const urlPath = (req.url || '/').split('?')[0];
      if (req.method === 'GET' && urlPath === '/v1/models') {
        requests.push({ method: req.method, url: urlPath, model: null, prompt: '' });
        const payload = JSON.stringify({
          object: 'list',
          data: [{ id: 'e2e-mock-model', object: 'model' }],
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(payload);
        return;
      }
      if (req.method === 'POST' && urlPath === '/v1/chat/completions') {
        let parsed = {};
        try {
          parsed = JSON.parse(bodyStr);
        } catch {}
        const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
        const promptText = messages.map((m) => String(m?.content || '')).join('\n');
        requests.push({
          method: req.method,
          url: urlPath,
          model: parsed.model || null,
          prompt: promptText,
        });
        let content = 'Przetłumaczony tekst z mock serwera';
        if (promptText.includes('Odpowiedz tylko jednym')) {
          content = 'Działa';
        } else if (promptText.includes('1.') && promptText.includes('2.')) {
          content = '1. Witaj z mock HTTP!\n2. Zażółć gęślą jaźń!';
        }
        const payload = JSON.stringify({
          id: 'chatcmpl-e2e-mock',
          object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content } }],
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(payload);
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `Unexpected mock route: ${req.method} ${urlPath}` }));
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  const apiUrl = `http://127.0.0.1:${addr.port}/v1`;
  return {
    apiUrl,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}

function writeTestWavFile(filePath, freqHz = 440, durationSec = 0.8, sampleRate = 24000) {
  const numSamples = Math.round(durationSec * sampleRate);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i += 1) {
    const sample = 0.35 * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
    buf.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }
  fs.writeFileSync(filePath, buf);
}

async function verifySecondaryWindow(urlFragment, label, { expectText = '', onReady = null } = {}) {
  const target = await waitForCdpTargetByUrl(urlFragment, 20000);
  const winCdp = new CdpClient(target.webSocketDebuggerUrl);
  try {
    await winCdp.connect();
    await winCdp.send('Runtime.enable');
    await winCdp.send('Page.enable');

    const deadline = Date.now() + 20000;
    let reemitted = false;
    let state = null;
    while (Date.now() < deadline) {
      try {
        state = await winCdp.evalValue(`(() => ({
          isPolyfill: Boolean(window.__VISIGLOT_BROWSER_POLYFILL__),
          hasTauriInternals: Boolean(window.__TAURI_INTERNALS__),
          inlineScripts: Array.from(document.querySelectorAll('script'))
            .filter((el) => !el.getAttribute('src') && (el.textContent || '').trim().length > 0)
            .length,
          htmlLen: document.body ? (document.body.innerHTML || '').trim().length : 0,
          text: document.body ? (document.body.innerText || '').trim() : '',
        }))()`);
        if (state && state.hasTauriInternals && state.htmlLen > 0) {
          if (onReady && !reemitted) {
            reemitted = true;
            await onReady();
            await new Promise((r) => setTimeout(r, 350));
            continue;
          }
          if (!expectText || state.text.includes(expectText)) {
            break;
          }
        }
      } catch {
        // Ignore transient eval errors while secondary WebView2 initializes.
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    if (!state || !state.hasTauriInternals || state.isPolyfill) {
      throw new Error(`Secondary window '${label}' missing real Tauri runtime: ${JSON.stringify(state)}`);
    }
    if (state.inlineScripts !== 0) {
      throw new Error(
        `Secondary window '${label}' violated strict CSP (inlineScripts=${state.inlineScripts})`
      );
    }
    if (state.htmlLen === 0 || (expectText && !state.text.includes(expectText))) {
      throw new Error(
        `Secondary window '${label}' did not render expected content (expectText=${JSON.stringify(expectText)}): ${JSON.stringify(state)}`
      );
    }
    if (winCdp.exceptions.length > 0) {
      throw new Error(
        `Uncaught JS exceptions in secondary window '${label}':\n${winCdp.exceptions.join('\n---\n')}`
      );
    }
    console.log(
      `PASS: Secondary window '${label}' verified (${target.url}, htmlLen=${state.htmlLen}, 0 JS exceptions)`
    );
  } finally {
    winCdp.close();
  }
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.exceptions = [];
    this.ws = null;
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve(), { once: true });
      ws.addEventListener('error', (ev) => reject(ev?.error || new Error('CDP WebSocket error')), {
        once: true,
      });
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg.method === 'Runtime.exceptionThrown') {
            const details = msg.params?.exceptionDetails;
            const summary =
              details?.exception?.description || details?.text || JSON.stringify(details);
            this.exceptions.push(String(summary));
            return;
          }
          if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
            const { resolve: res, reject: rej } = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) {
              rej(new Error(`CDP error ${msg.error.code}: ${msg.error.message}`));
            } else {
              res(msg.result);
            }
          }
        } catch {}
      });
    });
  }

  send(method, params = {}, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP command timed out: ${method}`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalValue(expression, { awaitPromise = false } = {}) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
    });
    if (res?.exceptionDetails) {
      throw new Error(
        `WebView2 JS exception: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`
      );
    }
    return res?.result?.value;
  }

  close() {
    try {
      this.ws?.close();
    } catch {}
  }
}

function stopProcessTree(proc) {
  if (!proc || proc.exitCode !== null) return;
  if (process.platform === 'win32' && proc.pid) {
    try {
      execFileSync('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { stdio: 'ignore' });
      return;
    } catch {}
  }
  try {
    proc.kill();
  } catch {}
}

function spawnAppAndLog(exePath, mergedArgs, appLogs) {
  const appProcess = spawn(exePath, [], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: mergedArgs,
    },
  });
  appProcess.stdout.on('data', (chunk) => appLogs.push(String(chunk)));
  appProcess.stderr.on('data', (chunk) => appLogs.push(String(chunk)));
  return appProcess;
}

async function launchWithCdpRetry(exePath, mergedArgs, appLogs) {
  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_LAUNCH_ATTEMPTS; attempt += 1) {
    console.log(`   Launch attempt ${attempt}/${MAX_LAUNCH_ATTEMPTS}...`);
    const appProcess = spawnAppAndLog(exePath, mergedArgs, appLogs);
    try {
      const mainTarget = await waitForMainCdpTarget(appProcess, TARGET_WAIT_TIMEOUT_MS);
      return { appProcess, mainTarget };
    } catch (err) {
      lastErr = err;
      stopProcessTree(appProcess);
      if (attempt < MAX_LAUNCH_ATTEMPTS) {
        console.warn(
          `WARN: Launch attempt ${attempt} failed (${err instanceof Error ? err.message : String(err)}). Retrying after cleanup...`
        );
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }
  throw lastErr || new Error('Failed to launch Visiglot with WebView2 CDP target');
}

async function runRealE2eFlows(cdp, expectedVersion) {
  // 1. Core read IPC checks
  const ipcResult = await cdp.evalValue(
    `(async () => {
      const diagnostics = await window.__TAURI_INTERNALS__.invoke('get_system_diagnostics');
      const settings = await window.__TAURI_INTERNALS__.invoke('get_settings');
      const translators = await window.__TAURI_INTERNALS__.invoke('get_dynamic_translators');
      const ocrEngines = await window.__TAURI_INTERNALS__.invoke('get_dynamic_ocr_engines');
      const nativePlugins = await window.__TAURI_INTERNALS__.invoke('get_native_plugins');
      return {
        diagnostics,
        hasSettings: Boolean(settings && settings.ui && settings.translation),
        translatorCount: Array.isArray(translators) ? translators.length : -1,
        ocrEngineCount: Array.isArray(ocrEngines) ? ocrEngines.length : -1,
        nativePluginCount: Array.isArray(nativePlugins) ? nativePlugins.length : -1,
      };
    })()`,
    { awaitPromise: true }
  );

  if (ipcResult?.diagnostics?.os !== 'windows') {
    throw new Error(
      `Expected diagnostics.os === 'windows', got: ${JSON.stringify(ipcResult?.diagnostics)}`
    );
  }
  if (ipcResult?.diagnostics?.app_version !== expectedVersion) {
    throw new Error(
      `Expected diagnostics.app_version === '${expectedVersion}', got '${ipcResult?.diagnostics?.app_version}'`
    );
  }
  if (!ipcResult?.hasSettings) {
    throw new Error('get_settings IPC did not return expected AppSettings shape');
  }
  if (ipcResult.translatorCount < 1) {
    throw new Error(
      `Expected >= 1 dynamic translator loaded from disk, got ${ipcResult.translatorCount}`
    );
  }
  console.log(
    `PASS: Real Rust IPC verified (os=${ipcResult.diagnostics.os}, app_version=${ipcResult.diagnostics.app_version}, dynamic_translators=${ipcResult.translatorCount}, dynamic_ocr=${ipcResult.ocrEngineCount}, native_plugins=${ipcResult.nativePluginCount})`
  );

  // 2. Real Settings persistence round-trip (toggle harmless boolean, verify, restore)
  const settingsRoundTrip = await cdp.evalValue(
    `(async () => {
      const original = await window.__TAURI_INTERNALS__.invoke('get_settings');
      const flipped = !original.ui.sound_cues_enabled;
      const updated = structuredClone(original);
      updated.ui.sound_cues_enabled = flipped;
      await window.__TAURI_INTERNALS__.invoke('save_settings', { settings: updated });
      try {
        const reloaded = await window.__TAURI_INTERNALS__.invoke('get_settings');
        return {
          originalVal: original.ui.sound_cues_enabled,
          flippedVal: flipped,
          reloadedVal: reloaded.ui.sound_cues_enabled,
        };
      } finally {
        await window.__TAURI_INTERNALS__.invoke('save_settings', { settings: original });
      }
    })()`,
    { awaitPromise: true }
  );
  if (settingsRoundTrip?.reloadedVal !== settingsRoundTrip?.flippedVal) {
    throw new Error(`Settings persistence round-trip failed: ${JSON.stringify(settingsRoundTrip)}`);
  }
  console.log(
    `PASS: Real settings persistence round-trip verified (${settingsRoundTrip.originalVal} -> ${settingsRoundTrip.reloadedVal} -> restored)`
  );

  // 3. Real Subtitle import + export round-trip with Polish diacritics
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-desktop-e2e-'));
  let createdBookId = null;
  try {
    const srtPath = path.join(tempDir, 'sample.srt');
    const assOut = path.join(tempDir, 'exported.ass');
    const vttOut = path.join(tempDir, 'exported.vtt');
    const srtContent = [
      '1',
      '00:00:01,250 --> 00:00:03,500',
      'Hello desktop world!',
      '',
      '2',
      '00:00:04,000 --> 00:00:06,750',
      'Zażółć gęślą jaźń',
      '',
    ].join('\n');
    fs.writeFileSync(srtPath, srtContent, 'utf8');

    const subResult = await cdp.evalValue(
      `(async () => {
        const project = await window.__TAURI_INTERNALS__.invoke('load_subtitles', {
          filePath: ${JSON.stringify(srtPath)},
        });
        project.entries[0].translated_text = 'Witaj świecie desktop!';
        project.entries[0].is_translated = true;
        project.entries[1].translated_text = 'Zażółć gęślą jaźń!';
        project.entries[1].is_translated = true;
        await window.__TAURI_INTERNALS__.invoke('export_subtitles', {
          params: {
            output_path: ${JSON.stringify(assOut)},
            project,
            use_translated: true,
            merge_dual: false,
            secondary_on_top: false,
            secondary_scale: 80,
            secondary_alpha: 0,
            line_char_limit: 42,
          },
        });
        await window.__TAURI_INTERNALS__.invoke('export_subtitles', {
          params: {
            output_path: ${JSON.stringify(vttOut)},
            project,
            use_translated: true,
            merge_dual: false,
            secondary_on_top: false,
            secondary_scale: 80,
            secondary_alpha: 0,
            line_char_limit: 42,
          },
        });
        return {
          count: project.entries.length,
          firstStartMs: project.entries[0].start_ms,
          secondText: project.entries[1].original_text,
        };
      })()`,
      { awaitPromise: true }
    );

    if (
      subResult?.count !== 2 ||
      subResult.firstStartMs !== 1250 ||
      subResult.secondText !== 'Zażółć gęślą jaźń'
    ) {
      throw new Error(`Subtitle import mismatch: ${JSON.stringify(subResult)}`);
    }
    const assText = fs.readFileSync(assOut, 'utf8');
    const vttText = fs.readFileSync(vttOut, 'utf8');
    if (!assText.includes('Witaj świecie desktop!') || !assText.includes('Zażółć gęślą jaźń!')) {
      throw new Error(`Exported ASS missing translated Polish text:\n${assText}`);
    }
    if (!vttText.startsWith('WEBVTT') || !vttText.includes('00:00:01.250 --> 00:00:03.500')) {
      throw new Error(`Exported VTT invalid:\n${vttText}`);
    }
    console.log('PASS: Real subtitle import & export round-trip (.srt -> .ass/.vtt) verified');

    // 4. Real Audiobook import + library CRUD round-trip
    const bookPath = path.join(tempDir, 'e2e_book.txt');
    const bookText = [
      'Rozdział 1: Początek',
      '',
      'To jest pierwszy akapit testowej książki audio z polskimi znakami: zażółć gęślą jaźń.',
      '',
      'Rozdział 2: Finał',
      '',
      'Drugi rozdział potwierdza pełny zapis i odczyt projektu z biblioteki.',
      '',
    ].join('\n');
    fs.writeFileSync(bookPath, bookText, 'utf8');

    const bookResult = await cdp.evalValue(
      `(async () => {
        const imported = await window.__TAURI_INTERNALS__.invoke('import_audiobook_source', {
          path: ${JSON.stringify(bookPath)},
          options: null,
        });
        const listAfterImport = await window.__TAURI_INTERNALS__.invoke('list_audiobook_projects');
        const loaded = await window.__TAURI_INTERNALS__.invoke('load_audiobook_project', {
          projectId: imported.id,
        });
        return {
          id: imported.id,
          sourceFormat: imported.sourceFormat,
          chapterCount: Array.isArray(imported.chapters) ? imported.chapters.length : 0,
          segmentCount: Array.isArray(imported.chapters)
            ? imported.chapters.reduce((sum, ch) => sum + (ch.segments?.length || 0), 0)
            : 0,
          inLibrary: Array.isArray(listAfterImport)
            ? listAfterImport.some((p) => p.id === imported.id)
            : false,
          loadedMatches: loaded && loaded.id === imported.id,
        };
      })()`,
      { awaitPromise: true }
    );
    createdBookId = bookResult?.id || null;

    if (
      !createdBookId ||
      bookResult.sourceFormat !== 'txt' ||
      bookResult.chapterCount < 2 ||
      bookResult.segmentCount < 2 ||
      !bookResult.inLibrary ||
      !bookResult.loadedMatches
    ) {
      throw new Error(`Audiobook import/CRUD round-trip failed: ${JSON.stringify(bookResult)}`);
    }
    console.log(
      `PASS: Real audiobook import & CRUD round-trip verified (${bookResult.chapterCount} chapters, ${bookResult.segmentCount} segments)`
    );
  } finally {
    if (createdBookId) {
      const deletedOk = await cdp
        .evalValue(
          `(async () => {
            await window.__TAURI_INTERNALS__.invoke('delete_audiobook_project', {
              projectId: ${JSON.stringify(createdBookId)},
              deleteAudioCache: true,
            });
            const listAfterDelete = await window.__TAURI_INTERNALS__.invoke('list_audiobook_projects');
            return Array.isArray(listAfterDelete) && !listAfterDelete.some((p) => p.id === ${JSON.stringify(createdBookId)});
          })()`,
          { awaitPromise: true }
        )
        .catch(() => false);
      if (!deletedOk) {
        console.warn(`WARN: Cleanup delete_audiobook_project(${createdBookId}) did not confirm removal`);
      }
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  // 5. Real WebView2 UI navigation sweep across all primary views
  const navTargets = [
    { label: 'subtitles', selector: '[data-testid="sidebar-nav-subtitles"]' },
    { label: 'audiobooks', selector: '[data-testid="sidebar-nav-audiobooks"]' },
    { label: 'chat', selector: '[data-testid="sidebar-nav-chat"]' },
    { label: 'benchmarks', selector: '[data-testid="sidebar-nav-benchmarks"]' },
    { label: 'history', selector: '[data-testid="sidebar-nav-history"]' },
    { label: 'settings', selector: 'aside button.sidebar-nav-item', pick: 'last' },
    { label: 'ocr', selector: '[data-testid="sidebar-nav-ocr"]' },
  ];
  for (const target of navTargets) {
    const res = await cdp.evalValue(
      `(async () => {
        const matches = Array.from(document.querySelectorAll(${JSON.stringify(target.selector)}));
        const btn = ${target.pick === 'last' ? 'matches.at(-1)' : 'matches[0]'};
        if (!btn) return { found: false };
        btn.click();
        const deadline = Date.now() + 8000;
        let snapshot = null;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 150));
          const main = document.querySelector('main');
          const rect = main ? main.getBoundingClientRect() : null;
          snapshot = {
            found: true,
            active: btn.classList.contains('active'),
            label: (btn.innerText || btn.getAttribute('title') || '').trim().slice(0, 40),
            mainWidth: rect ? Math.round(rect.width) : 0,
            mainHeight: rect ? Math.round(rect.height) : 0,
            textLen: main ? (main.innerText || '').trim().length : 0,
          };
          if (snapshot.active && snapshot.mainWidth >= 300 && snapshot.textLen > 0) {
            await new Promise((r) => setTimeout(r, 200));
            return snapshot;
          }
        }
        return snapshot;
      })()`,
      { awaitPromise: true }
    );
    if (!res?.found || !res.active || res.mainWidth < 300 || res.textLen === 0) {
      throw new Error(`Tab navigation check failed for '${target.label}': ${JSON.stringify(res)}`);
    }
  }
  if (cdp.exceptions.length > 0) {
    throw new Error(`Uncaught JS exceptions in WebView2:\n${cdp.exceptions.join('\n---\n')}`);
  }
  console.log(
    `PASS: Real WebView2 navigation sweep verified (${navTargets.map((t) => t.label).join(', ')}, 0 uncaught JS exceptions)`
  );

  // 6. Real local mock HTTP LLM + dynamic QuickJS translation E2E
  await runMockHttpTranslationE2e(cdp);

  // 7. Real audio DSP + FFmpeg dubbing export E2E
  await runAudioAndFfmpegE2e(cdp);

  // 8. Real secondary WebView2 windows E2E (game-hud & dictation-overlay)
  await runSecondaryWindowsE2e(cdp);
}

async function runMockHttpTranslationE2e(cdp) {
  const mockServer = await createMockLlmServer();
  const originalSettings = await cdp.evalValue(
    `window.__TAURI_INTERNALS__.invoke('get_settings')`,
    { awaitPromise: true }
  );
  try {
    const modelsRes = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('fetch_llm_models', {
        apiUrl: ${JSON.stringify(mockServer.apiUrl)},
        apiKey: 'e2e-key',
      })`,
      { awaitPromise: true }
    );
    if (!modelsRes?.success || !modelsRes.models?.includes('e2e-mock-model')) {
      throw new Error(`fetch_llm_models failed: ${JSON.stringify(modelsRes)}`);
    }

    const connRes = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('test_llm_connection', {
        apiUrl: ${JSON.stringify(mockServer.apiUrl)},
        apiKey: 'e2e-key',
        model: 'e2e-mock-model',
      })`,
      { awaitPromise: true }
    );
    if (!connRes?.success || !String(connRes.reply || '').includes('Działa')) {
      throw new Error(`test_llm_connection failed: ${JSON.stringify(connRes)}`);
    }

    const updated = structuredClone(originalSettings);
    updated.translation.active_provider = 'dynamic:hy_mt3';
    updated.subtitles.dubbing_three_stage_translation = false;
    updated.plugin_configs = updated.plugin_configs || {};
    updated.plugin_configs.hy_mt3 = {
      api_url: mockServer.apiUrl,
      model: 'e2e-mock-model',
      api_key: 'e2e-key',
    };
    await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('save_settings', { settings: ${JSON.stringify(updated)} })`,
      { awaitPromise: true }
    );

    const singleTranslated = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('translate_text', {
        text: 'Hello from real desktop E2E',
        fromLang: 'en',
        toLang: 'pl',
        provider: 'dynamic:hy_mt3',
      })`,
      { awaitPromise: true }
    );
    if (!String(singleTranslated || '').includes('Przetłumaczony tekst z mock serwera')) {
      throw new Error(`translate_text (dynamic:hy_mt3) unexpected output: ${JSON.stringify(singleTranslated)}`);
    }

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-subtr-'));
    try {
      const srtPath = path.join(tempDir, 'chunk.srt');
      fs.writeFileSync(
        srtPath,
        [
          '1',
          '00:00:00,200 --> 00:00:01,500',
          'Hello from mock HTTP',
          '',
          '2',
          '00:00:02,000 --> 00:00:03,500',
          'Second subtitle line',
          '',
        ].join('\n'),
        'utf8'
      );
      const chunkRes = await cdp.evalValue(
        `(async () => {
          const project = await window.__TAURI_INTERNALS__.invoke('load_subtitles', {
            filePath: ${JSON.stringify(srtPath)},
          });
          return await window.__TAURI_INTERNALS__.invoke('translate_subtitle_chunk', {
            entries: project.entries,
            fromLang: 'en',
            toLang: 'pl',
            promptProfile: 'default',
            customPrompt: null,
          });
        })()`,
        { awaitPromise: true }
      );
      if (
        !chunkRes?.success ||
        !Array.isArray(chunkRes.translations) ||
        chunkRes.translations.length !== 2 ||
        !chunkRes.translations[0].includes('Witaj z mock HTTP!') ||
        !chunkRes.translations[1].includes('Zażółć gęślą jaźń!')
      ) {
        throw new Error(`translate_subtitle_chunk failed: ${JSON.stringify(chunkRes)}`);
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }

    const getModelsCount = mockServer.requests.filter(
      (r) => r.method === 'GET' && r.url === '/v1/models'
    ).length;
    const chatCount = mockServer.requests.filter(
      (r) => r.method === 'POST' && r.url === '/v1/chat/completions'
    ).length;
    if (getModelsCount < 1 || chatCount < 3) {
      throw new Error(
        `Expected mock HTTP hits (GET /v1/models >= 1, POST /v1/chat/completions >= 3), got ${JSON.stringify(mockServer.requests)}`
      );
    }
    console.log(
      `PASS: Real mock HTTP LLM + QuickJS translation E2E verified (GET /v1/models=${getModelsCount}, POST /v1/chat/completions=${chatCount})`
    );
  } finally {
    await cdp
      .evalValue(
        `window.__TAURI_INTERNALS__.invoke('save_settings', { settings: ${JSON.stringify(originalSettings)} })`,
        { awaitPromise: true }
      )
      .catch(() => {});
    await mockServer.close();
  }
}

async function runAudioAndFfmpegE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-audio-'));
  try {
    const wav1 = path.join(tempDir, 'clip1.wav');
    const wav2 = path.join(tempDir, 'clip2.wav');
    const srtPath = path.join(tempDir, 'dub.srt');
    const outWav = path.join(tempDir, 'dubbed_mix.wav');
    const outMp3 = path.join(tempDir, 'dubbed_mix.mp3');
    writeTestWavFile(wav1, 330, 0.8, 24000);
    writeTestWavFile(wav2, 440, 0.8, 24000);
    fs.writeFileSync(
      srtPath,
      [
        '1',
        '00:00:00,200 --> 00:00:01,200',
        'First dubbed clip',
        '',
        '2',
        '00:00:01,500 --> 00:00:02,600',
        'Second dubbed clip',
        '',
      ].join('\n'),
      'utf8'
    );

    const peaksRes = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('get_audio_waveform_peaks', {
        path: ${JSON.stringify(wav1)},
        buckets: 64,
      })`,
      { awaitPromise: true }
    );
    const maxPeak = Array.isArray(peaksRes?.peaks) ? Math.max(...peaksRes.peaks) : 0;
    if (!Array.isArray(peaksRes?.peaks) || peaksRes.peaks.length !== 64 || maxPeak <= 0 || peaksRes.durationSec < 0.7) {
      throw new Error(`get_audio_waveform_peaks failed: ${JSON.stringify(peaksRes)}`);
    }

    await cdp.evalValue(
      `(async () => {
        const project = await window.__TAURI_INTERNALS__.invoke('load_subtitles', {
          filePath: ${JSON.stringify(srtPath)},
        });
        project.entries[0].translated_text = 'Pierwszy klip';
        project.entries[0].is_translated = true;
        project.entries[0].audio_file = ${JSON.stringify(wav1)};
        project.entries[0].audio_duration = 0.8;
        project.entries[1].translated_text = 'Drugi klip';
        project.entries[1].is_translated = true;
        project.entries[1].audio_file = ${JSON.stringify(wav2)};
        project.entries[1].audio_duration = 0.8;
        await window.__TAURI_INTERNALS__.invoke('export_dubbed_audio', {
          request: {
            path: ${JSON.stringify(outWav)},
            entries: project.entries,
            smartPlacement: true,
            normalizeLoudness: true,
            targetLufs: -16,
            maxSpeedup: 1.5,
            normalizePerClip: false,
            clipFadeMs: 10,
            allowTailOverlap: false,
          },
        });
      })()`,
      { awaitPromise: true }
    );
    const wavStat = fs.statSync(outWav);
    if (wavStat.size <= 1000) {
      throw new Error(`Exported WAV too small: ${wavStat.size} bytes`);
    }

    const hasFfmpeg = await cdp.evalValue(`window.__TAURI_INTERNALS__.invoke('check_ffmpeg')`, {
      awaitPromise: true,
    });
    if (!hasFfmpeg) {
      if (process.env.E2E_REQUIRE_FFMPEG === '1') {
        throw new Error('check_ffmpeg returned false while E2E_REQUIRE_FFMPEG=1');
      }
      console.log(
        `PASS: Pure-Rust audio DSP + WAV dub mix verified (peaks=64, wav=${wavStat.size} bytes); SKIP FFmpeg MP3/probe (ffmpeg not in PATH)`
      );
      return;
    }

    const probeWav = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('probe_media_streams', { path: ${JSON.stringify(wav1)} })`,
      { awaitPromise: true }
    );
    const wavAudioStream = Array.isArray(probeWav?.streams)
      ? probeWav.streams.find((s) => s.codecType === 'audio')
      : null;
    if (!wavAudioStream || wavAudioStream.sampleRate !== 24000 || wavAudioStream.channels !== 1) {
      throw new Error(`probe_media_streams(wav1) unexpected: ${JSON.stringify(probeWav)}`);
    }

    await cdp.evalValue(
      `(async () => {
        const project = await window.__TAURI_INTERNALS__.invoke('load_subtitles', {
          filePath: ${JSON.stringify(srtPath)},
        });
        project.entries[0].translated_text = 'Pierwszy klip';
        project.entries[0].is_translated = true;
        project.entries[0].audio_file = ${JSON.stringify(wav1)};
        project.entries[0].audio_duration = 0.8;
        project.entries[1].translated_text = 'Drugi klip';
        project.entries[1].is_translated = true;
        project.entries[1].audio_file = ${JSON.stringify(wav2)};
        project.entries[1].audio_duration = 0.8;
        await window.__TAURI_INTERNALS__.invoke('export_dubbed_audio', {
          request: {
            path: ${JSON.stringify(outMp3)},
            entries: project.entries,
            smartPlacement: true,
            normalizeLoudness: true,
            targetLufs: -16,
            maxSpeedup: 1.5,
            normalizePerClip: false,
            clipFadeMs: 10,
            allowTailOverlap: false,
          },
        });
      })()`,
      { awaitPromise: true }
    );
    const mp3Stat = fs.statSync(outMp3);
    if (mp3Stat.size <= 1000) {
      throw new Error(`Exported MP3 too small: ${mp3Stat.size} bytes`);
    }
    const probeMp3 = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('probe_media_streams', { path: ${JSON.stringify(outMp3)} })`,
      { awaitPromise: true }
    );
    const mp3AudioStream = Array.isArray(probeMp3?.streams)
      ? probeMp3.streams.find((s) => s.codecType === 'audio')
      : null;
    if (!mp3AudioStream || mp3AudioStream.codecName !== 'mp3' || (probeMp3.durationSeconds || 0) < 1.0) {
      throw new Error(`probe_media_streams(outMp3) unexpected: ${JSON.stringify(probeMp3)}`);
    }
    console.log(
      `PASS: Real audio DSP + FFmpeg export E2E verified (peaks=64, wav=${wavStat.size}B, mp3=${mp3Stat.size}B, duration=${probeMp3.durationSeconds.toFixed(2)}s)`
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runSecondaryWindowsE2e(cdp) {
  const originalSettings = await cdp.evalValue(
    `window.__TAURI_INTERNALS__.invoke('get_settings')`,
    { awaitPromise: true }
  );
  try {
    // game-hud window
    await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('show_game_hud', {
        text: 'E2E HUD Overlay',
        x: 80,
        y: 80,
        width: 280,
        height: 48,
        mode: 'floating',
        lines: null,
        colorProfile: null,
      })`,
      { awaitPromise: true }
    );
    const hudState = await cdp.evalValue(`window.__TAURI_INTERNALS__.invoke('get_game_hud_state')`, {
      awaitPromise: true,
    });
    if (hudState?.text !== 'E2E HUD Overlay') {
      throw new Error(`get_game_hud_state mismatch: ${JSON.stringify(hudState)}`);
    }
    await verifySecondaryWindow('?window=game-hud', 'game-hud', {
      expectText: 'E2E HUD Overlay',
      onReady: () =>
        cdp.evalValue(
          `window.__TAURI_INTERNALS__.invoke('show_game_hud', {
            text: 'E2E HUD Overlay',
            x: 80,
            y: 80,
            width: 280,
            height: 48,
            mode: 'floating',
            lines: null,
            colorProfile: null,
          })`,
          { awaitPromise: true }
        ),
    });
    await cdp.evalValue(`window.__TAURI_INTERNALS__.invoke('hide_game_hud')`, {
      awaitPromise: true,
    });

    // dictation-overlay window
    const updated = structuredClone(originalSettings);
    updated.speech.dictation_overlay_enabled = true;
    await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('save_settings', { settings: ${JSON.stringify(updated)} })`,
      { awaitPromise: true }
    );
    await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('show_dictation_overlay', {
        phase: 'recording',
        label: 'E2E Recording',
        noticeCode: null,
      })`,
      { awaitPromise: true }
    );
    await verifySecondaryWindow('?window=dictation-overlay', 'dictation-overlay', {
      onReady: () =>
        cdp.evalValue(
          `window.__TAURI_INTERNALS__.invoke('show_dictation_overlay', {
            phase: 'recording',
            label: 'E2E Recording',
            noticeCode: null,
          })`,
          { awaitPromise: true }
        ),
    });
    await cdp.evalValue(`window.__TAURI_INTERNALS__.invoke('hide_dictation_overlay')`, {
      awaitPromise: true,
    });
  } finally {
    await cdp.evalValue(`window.__TAURI_INTERNALS__.invoke('hide_game_hud')`, {
      awaitPromise: true,
    }).catch(() => {});
    await cdp.evalValue(`window.__TAURI_INTERNALS__.invoke('hide_dictation_overlay')`, {
      awaitPromise: true,
    }).catch(() => {});
    await cdp
      .evalValue(
        `window.__TAURI_INTERNALS__.invoke('save_settings', { settings: ${JSON.stringify(originalSettings)} })`,
        { awaitPromise: true }
      )
      .catch(() => {});
  }
}

async function main() {
  const exePath = resolveAppExecutable(process.argv.slice(2));
  const expectedVersion = JSON.parse(
    fs.readFileSync(path.resolve('src-tauri/tauri.conf.json'), 'utf8')
  ).version;

  console.log(`🚀 Visiglot Desktop E2E Suite (WebView2 CDP)`);
  console.log(`   Binary: ${exePath}`);
  console.log(`   Expected version: ${expectedVersion}`);
  console.log(`   CDP endpoint: ${CDP_URL}`);

  const appLogs = [];
  const existingArgs = (process.env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS || '').trim();
  const cdpFlag = `--remote-debugging-port=${CDP_PORT}`;
  const mergedArgs = existingArgs.includes('--remote-debugging-port')
    ? existingArgs
    : `${cdpFlag} ${existingArgs}`.trim();

  let appProcess = null;
  let cdp = null;
  try {
    const launched = await launchWithCdpRetry(exePath, mergedArgs, appLogs);
    appProcess = launched.appProcess;
    const mainTarget = launched.mainTarget;
    console.log(`PASS: Connected to WebView2 target (${mainTarget.url})`);

    cdp = new CdpClient(mainTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    const deadline = Date.now() + 45000;
    let bootMetrics = null;
    while (Date.now() < deadline) {
      if (appProcess.exitCode !== null) {
        throw new Error(`visiglot.exe exited during boot with code ${appProcess.exitCode}`);
      }
      try {
        bootMetrics = await cdp.evalValue(`(() => {
          const aside = document.querySelector('aside');
          const main = document.querySelector('main');
          const asideRect = aside ? aside.getBoundingClientRect() : null;
          const mainRect = main ? main.getBoundingClientRect() : null;
          return {
            hasAside: Boolean(aside),
            asideWidth: asideRect ? asideRect.width : 0,
            mainWidth: mainRect ? mainRect.width : 0,
            mainHeight: mainRect ? mainRect.height : 0,
            navButtons: document.querySelectorAll('aside button').length,
            isPolyfill: Boolean(window.__VISIGLOT_BROWSER_POLYFILL__),
            hasTauriInternals: Boolean(window.__TAURI_INTERNALS__),
            inlineScripts: Array.from(document.querySelectorAll('script'))
              .filter((el) => !el.getAttribute('src') && (el.textContent || '').trim().length > 0)
              .length,
          };
        })()`);
        if (bootMetrics?.hasAside && bootMetrics.mainWidth >= 300) {
          break;
        }
      } catch {
        // Ignore transient execution context errors while WebView2 navigates from about:blank.
      }
      await new Promise((r) => setTimeout(r, 300));
    }

    if (!bootMetrics?.hasAside || bootMetrics.mainWidth < 300) {
      throw new Error(`AppShell did not finish rendering in time: ${JSON.stringify(bootMetrics)}`);
    }
    if (bootMetrics.isPolyfill) {
      throw new Error('Expected real Tauri desktop runtime, not browser polyfill');
    }
    if (!bootMetrics.hasTauriInternals) {
      throw new Error('Missing window.__TAURI_INTERNALS__ in desktop WebView2 runtime');
    }
    if (bootMetrics.inlineScripts !== 0) {
      throw new Error(
        `Expected 0 inline scripts under strict CSP, found ${bootMetrics.inlineScripts}`
      );
    }
    if (bootMetrics.navButtons < 5) {
      throw new Error(`Expected >= 5 sidebar nav buttons, found ${bootMetrics.navButtons}`);
    }
    console.log(
      `PASS: Real WebView2 AppShell rendered (non-polyfill, strict CSP, ${bootMetrics.navButtons} nav buttons, main=${Math.round(bootMetrics.mainWidth)}x${Math.round(bootMetrics.mainHeight)})`
    );

    await runRealE2eFlows(cdp, expectedVersion);

    if (SCREENSHOT_PATH) {
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      if (shot?.data) {
        fs.writeFileSync(SCREENSHOT_PATH, Buffer.from(shot.data, 'base64'));
        console.log(`📸 Saved desktop E2E screenshot to ${SCREENSHOT_PATH}`);
      }
    }

    console.log('✅ Visiglot Windows Desktop E2E Suite PASSED.');
  } finally {
    cdp?.close();
    stopProcessTree(appProcess);
    if (APP_LOG_PATH) {
      try {
        fs.writeFileSync(APP_LOG_PATH, appLogs.join(''), 'utf8');
      } catch {}
    }
  }
}

main().catch((err) => {
  console.error('❌ Visiglot Windows Desktop Smoke Test FAILED:\n', err.message || err);
  process.exit(1);
});
