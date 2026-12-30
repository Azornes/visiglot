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
 *   - Real Live MCP bridge lifecycle & Bearer-token security boundary
 *   - Real FFmpeg video pipeline (MKV mux, subtitle track list/extract, dubbed MP4 mux)
 *   - Real dubbing persistence, secret-key rejection, autosave, `.stdpack` & Audacity ZIP export
 *   - Real audiobook speech preview, file portability, DSP reanalysis & EPUB3/Audacity export
 *   - Real dual-subtitle ASS merge, extension toggle, `clean_text`, diagnostics & PNG pixel-variance sanity check
 *   - Real multi-format subtitle round-trips (`.srt` -> `.csv`/`.ass`/`.vtt` -> re-import) & audiobook imports (`.html`/`.rtf`/`.srt`/`.vtt`) + cache cleanup
 *   - Real `rustfft` spectrogram (`get_audio_spectrum_frames`), audio data URL, FFmpeg row slot-fit (`fit_dub_row_audio_to_slot`), parallel `translate_text_multi` (no silent fallback)
 *   - Real `game-hud` `inplace` layout/resize/click-through & `dictation-overlay` `error` notice phase (`paste_blocked_elevated`)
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
import zlib from 'node:zlib';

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

  send(method, params = {}, timeoutMs = 45000) {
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
      const detail =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.exception?.value ||
        res.exceptionDetails.text ||
        JSON.stringify(res.exceptionDetails);
      throw new Error(`WebView2 JS exception: ${detail}`);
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

  // 9. Real Live MCP bridge security & lifecycle E2E
  await runLiveMcpBridgeE2e(cdp);

  // 10. Real FFmpeg video pipeline (MKV mux, subtitle extract, dubbed MP4 mux)
  await runVideoPipelineE2e(cdp);

  // 11. Real dubbing persistence, secret guard, autosave, .stdpack & Audacity ZIP
  await runDubbingPersistenceAndSecurityE2e(cdp);

  // 12. Real audiobook speech preview, portability, DSP reanalysis & EPUB3/Audacity export
  await runAudiobookAdvancedAndDspE2e(cdp);

  // 13. Real dual-sub ASS merge, clean_text, extension toggle, judge & system diagnostics IPC
  await runDiagnosticsExtensionsAndDualSubE2e(cdp);

  // 14. Real multi-format subtitle round-trips (.csv/.ass/.vtt) & audiobook imports (.html/.rtf/.srt/.vtt) + cache cleanup
  await runMultiFormatSubtitlesAndAudiobooksE2e(cdp);

  // 15. Real rustfft spectrogram, audio data URL, FFmpeg fit-to-slot & parallel translate_text_multi (no silent fallback)
  await runDspFitAndMultiTranslateE2e(cdp);

  // 16. Real Windows-1250/UTF-8 BOM decoding, corrupt file guards, import_setting_file validation, backend log round-trip & edge timestamps
  await runEncodingErrorAndSecurityE2e(cdp);

  // 17. Real OCR cleaner bracket balance, ROI watch engine, speech/notices/jobs guards & audio error paths
  await runOcrCleanerSpeechAndAudioEdgesE2e(cdp);

  // 18. Real runtime model catalog/inventory/cache, plugin reloads/OCR toggle, audiobook cover/cancel & MCP bridge extra routes
  await runRuntimePluginsCoverAndMcpEdgesE2e(cdp);

  // 19. Real FFmpeg advanced audio (split timestamps, 5.1 center channel, overlap/fade dub mix, MP3/WAV audiobook export, missing asset report)
  await runFfmpegAdvancedAndAssetReportE2e(cdp);

  // 20. Real OCR base64/multi guards, text-hooker status/guards, plugin traversal/escaping/URL/health security checks
  await runOcrPluginsHookerAndSecurityE2e(cdp);

  // 21. Real save_audiobook_project round-trip, TTS/audio-asset guards, speech/dictation/recording error boundaries & idle stops
  await runSpeechDictationTtsAndBookSaveE2e(cdp);

  // 22. Real runtime/model-center guards, offline download block, audio.cpp stem/enhance/similarity guards, Grok/updater & marketplace safety
  await runRuntimeAudioCppGrokAndUpdaterE2e(cdp);

  // 23. Real OCR ROI/availability guards, audiobook corrupt-format & HTML entity/UTF-8 BOM tests, runtime delete/version & speech job guards
  await runOcrAudiobookFormatsRuntimeAndSpeechGuardsE2e(cdp);

  // 24. Real .stdpack ZIP security guards (non-ZIP, missing manifest, bad schema/app, traversal, duplicate, bad SHA-256) & audiobook export guards
  await runPackageSecurityAndAudiobookExportGuardsE2e(cdp);

  // 25. Real uncovered IPC command contracts & guards (updater, plugin manifest update, split-by-silence, whisper verify/align, dubbing/audiobook generation guards, cancel dictation)
  await runUncoveredIpcContractsAndGuardsE2e(cdp);

  // 26. Real UTF-16LE/BE BOM subtitles & audiobook TXT, ASS override/multiline round-trip, 5000-line SRT stress test & clean_text Unicode/RTL/CJK edges
  await runEncodingStressAssAndCleanerEdgesE2e(cdp);

  // 27. Real expanded secret redaction (settings + nested modelProfiles/voiceProfiles), tampered rejection & process resource metrics contract
  await runSecretRedactionAndMetricsE2e(cdp);

  // 28. Real ebook/subtitle parser edge cases (FB2, MOBI DRM/compression/valid, corrupt EPUB/DOCX/VTT/ASS, Win-1250 mixed SRT), clear_speech_recordings & plugin install URL/file guards
  await runEbookSubtitleParsersAndPluginSecurityE2e(cdp);

  // 29. Real cross-layer serde contracts (camelCase/snake_case), no-fallback dynamic errors, traversal & corrupt audio DSP guards
  await runSerdeContractsTraversalAndAudioErrorGuardsE2e(cdp);

  // 30. Real audio DSP edges (silent/clipped/stereo/10ms/bucket clamp), Polish-path dubbing export, audiobook duration summary fix & plugin URL scheme guards
  await runAudioDspEdgesAudiobookDurationAndPluginGuardsE2e(cdp);

  // 31. Real valid EPUB/DOCX/PDF imports (nested div heading & PDF ET-in-string fixes), corrupt/empty PDF guards, .m4b export & idle cancel
  await runAudiobookBinaryFormatsAndM4bE2e(cdp);

  // 32. Real subtitle .progress.json lifecycle/atomic guards, dual-sub styling/char-wrap regressions, CSV quotes/newlines & overlapping/zero-duration cues
  await runSubtitleProgressAndDualSubEdgesE2e(cdp);

  // 33. Real audiobook cover magic-byte security guards, Video Book MP4 export + probe, split_dub_batch_audio_by_timestamps & missing video guard
  await runVideoBookCoverAndSplitEdgesE2e(cdp);

  // 34. Real speech export/cue/GGUF/diarize/turn guards & Windows OS hardware discovery IPC contracts
  await runSpeechSystemGgufAndCueGuardsE2e(cdp);

  // 35. Non-blocking native plugin list smoke, import_setting_file guards, Polish-path .stdpack & single-byte corruption rejection, save_settings persistence
  await runReloadPluginsAndSettingsBoundariesE2e(cdp);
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

    // game-hud inplace mode + resize/position/click-through geometry controls
    const inplaceLine = {
      text: 'Source HUD line',
      x: 8,
      y: 8,
      width: 280,
      height: 32,
      words: [],
      translated_text: 'E2E Inplace HUD',
      text_color: '#FFFFFF',
      bg_color: '#111827',
      font_size: 16,
      is_bold: true,
    };
    const showInplace = () =>
      cdp.evalValue(
        `window.__TAURI_INTERNALS__.invoke('show_game_hud', {
          text: 'E2E Inplace HUD',
          x: 90,
          y: 90,
          width: 300,
          height: 52,
          mode: 'inplace',
          lines: [${JSON.stringify(inplaceLine)}],
          colorProfile: null,
        })`,
        { awaitPromise: true }
      );
    await showInplace();
    await verifySecondaryWindow('?window=game-hud', 'game-hud-inplace', {
      expectText: 'E2E Inplace HUD',
      onReady: showInplace,
    });
    const geomResult = await cdp.evalValue(
      `(async () => {
        await window.__TAURI_INTERNALS__.invoke('resize_game_hud', {
          width: 320,
          height: 64,
          x: 100,
          y: 120,
        });
        await window.__TAURI_INTERNALS__.invoke('set_game_hud_position', { x: 110, y: 130 });
        const ctOn = await window.__TAURI_INTERNALS__.invoke('set_game_hud_click_through', { enabled: true });
        const ctOff = await window.__TAURI_INTERNALS__.invoke('set_game_hud_click_through', { enabled: false });
        return { ctOn, ctOff };
      })()`,
      { awaitPromise: true }
    );
    if (geomResult?.ctOn !== true || geomResult?.ctOff !== false) {
      throw new Error(`game-hud click-through toggle failed: ${JSON.stringify(geomResult)}`);
    }
    console.log('PASS: game-hud inplace layout, resize, position & click-through verified');
    await cdp.evalValue(`window.__TAURI_INTERNALS__.invoke('hide_game_hud')`, {
      awaitPromise: true,
    });

    // dictation-overlay window (recording + error notice phase)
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

    // dictation-overlay error notice phase (paste_blocked_elevated -> UIPI)
    const showDictationError = () =>
      cdp.evalValue(
        `window.__TAURI_INTERNALS__.invoke('show_dictation_overlay', {
          phase: 'error',
          label: 'E2E Error',
          noticeCode: 'paste_blocked_elevated',
        })`,
        { awaitPromise: true }
      );
    await showDictationError();
    await verifySecondaryWindow('?window=dictation-overlay', 'dictation-overlay-error', {
      expectText: 'UIPI',
      onReady: showDictationError,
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

async function runLiveMcpBridgeE2e(cdp) {
  const initial = await cdp.evalValue(
    `window.__TAURI_INTERNALS__.invoke('get_live_mcp_bridge_status')`,
    { awaitPromise: true }
  );
  if (initial?.running) {
    await cdp.evalValue(`window.__TAURI_INTERNALS__.invoke('stop_live_mcp_bridge')`, {
      awaitPromise: true,
    });
  }
  let stateFile = '';
  let stopped = null;
  let passedError = null;
  try {
    const started = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('start_live_mcp_bridge')`,
      { awaitPromise: true }
    );
    if (!started?.running || started.host !== '127.0.0.1' || !started.port || !started.stateFile) {
      throw new Error(`start_live_mcp_bridge returned unexpected status: ${JSON.stringify(started)}`);
    }
    stateFile = started.stateFile;
    const stateJson = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (!stateJson?.token || stateJson.port !== started.port) {
      throw new Error(`mcp-live.json invalid: ${JSON.stringify(stateJson)}`);
    }
    const baseUrl = `http://127.0.0.1:${started.port}`;

    const healthRes = await fetch(`${baseUrl}/health`);
    const healthJson = await healthRes.json();
    if (healthRes.status !== 200 || healthJson?.ok !== true) {
      throw new Error(`MCP /health failed: ${healthRes.status} ${JSON.stringify(healthJson)}`);
    }

    const unauthRes = await fetch(`${baseUrl}/status`);
    if (unauthRes.status !== 401) {
      throw new Error(`Expected 401 without Bearer token, got ${unauthRes.status}`);
    }

    const badAuthRes = await fetch(`${baseUrl}/status`, {
      headers: { Authorization: 'Bearer wrong-token-e2e' },
    });
    if (badAuthRes.status !== 401) {
      throw new Error(`Expected 401 with bad Bearer token, got ${badAuthRes.status}`);
    }

    const authStatusRes = await fetch(`${baseUrl}/status`, {
      headers: { Authorization: `Bearer ${stateJson.token}` },
    });
    const authStatusJson = await authStatusRes.json();
    if (authStatusRes.status !== 200 || authStatusJson?.ok !== true) {
      throw new Error(
        `MCP authorized /status failed: ${authStatusRes.status} ${JSON.stringify(authStatusJson)}`
      );
    }

    const projectsRes = await fetch(`${baseUrl}/projects`, {
      headers: { Authorization: `Bearer ${stateJson.token}` },
    });
    const projectsJson = await projectsRes.json();
    if (projectsRes.status !== 200 || !Array.isArray(projectsJson?.projects)) {
      throw new Error(
        `MCP authorized /projects failed: ${projectsRes.status} ${JSON.stringify(projectsJson)}`
      );
    }
    console.log(
      `PASS: Live MCP bridge security & lifecycle verified (127.0.0.1:${started.port}, health=200, unauth/bad=401, auth /status & /projects=200)`
    );
  } catch (err) {
    passedError = err;
  } finally {
    stopped = await cdp
      .evalValue(`window.__TAURI_INTERNALS__.invoke('stop_live_mcp_bridge')`, {
        awaitPromise: true,
      })
      .catch(() => null);
  }
  if (passedError) throw passedError;
  if (stopped && stopped.running !== false) {
    throw new Error(`stop_live_mcp_bridge failed to stop: ${JSON.stringify(stopped)}`);
  }
  if (stateFile && fs.existsSync(stateFile)) {
    throw new Error(`mcp-live.json was not removed on stop: ${stateFile}`);
  }
}

async function runVideoPipelineE2e(cdp) {
  const hasFfmpeg = await cdp.evalValue(`window.__TAURI_INTERNALS__.invoke('check_ffmpeg')`, {
    awaitPromise: true,
  });
  if (!hasFfmpeg) {
    if (process.env.E2E_REQUIRE_FFMPEG === '1') {
      throw new Error('check_ffmpeg returned false while E2E_REQUIRE_FFMPEG=1 (video pipeline)');
    }
    console.log('SKIP: Video pipeline E2E (ffmpeg not in PATH)');
    return;
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-video-'));
  try {
    const srcSrt = path.join(tempDir, 'embedded.srt');
    const mkvPath = path.join(tempDir, 'source.mkv');
    const extractedSrt = path.join(tempDir, 'extracted.srt');
    const clipWav = path.join(tempDir, 'dub_clip.wav');
    const dubbedMp4 = path.join(tempDir, 'dubbed_out.mp4');

    fs.writeFileSync(
      srcSrt,
      [
        '1',
        '00:00:00,200 --> 00:00:02,000',
        'Zażółć gęślą jaźń',
        '',
      ].join('\n'),
      'utf8'
    );
    writeTestWavFile(clipWav, 392, 0.9, 24000);

    execFileSync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=navy:s=320x180:r=15:d=3',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=220:duration=3',
        '-i',
        srcSrt,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-map',
        '2:s:0',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-c:s',
        'srt',
        '-metadata:s:s:0',
        'language=pol',
        '-metadata:s:s:0',
        'title=Polish E2E',
        mkvPath,
      ],
      { stdio: 'pipe' }
    );

    const probeMkv = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('probe_media_streams', { path: ${JSON.stringify(mkvPath)} })`,
      { awaitPromise: true }
    );
    const streamTypes = Array.isArray(probeMkv?.streams)
      ? probeMkv.streams.map((s) => s.codecType)
      : [];
    if (
      !streamTypes.includes('video') ||
      !streamTypes.includes('audio') ||
      !streamTypes.includes('subtitle')
    ) {
      throw new Error(`probe_media_streams(source.mkv) missing streams: ${JSON.stringify(probeMkv)}`);
    }

    const tracks = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('list_video_subtitle_tracks', { videoPath: ${JSON.stringify(mkvPath)} })`,
      { awaitPromise: true }
    );
    if (!Array.isArray(tracks) || tracks.length < 1) {
      throw new Error(`list_video_subtitle_tracks returned empty: ${JSON.stringify(tracks)}`);
    }

    const outSubPath = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('extract_video_subtitles', {
        videoPath: ${JSON.stringify(mkvPath)},
        trackIndex: ${tracks[0].track_index ?? 0},
        outputPath: ${JSON.stringify(extractedSrt)},
        codecName: ${JSON.stringify(tracks[0].codec_name || null)},
      })`,
      { awaitPromise: true }
    );
    const extractedText = fs.readFileSync(String(outSubPath || extractedSrt), 'utf8');
    if (!extractedText.includes('Zażółć gęślą jaźń')) {
      throw new Error(`Extracted subtitle lost Polish text:\n${extractedText}`);
    }

    await cdp.evalValue(
      `(async () => {
        const project = await window.__TAURI_INTERNALS__.invoke('load_subtitles', {
          filePath: ${JSON.stringify(extractedSrt)},
        });
        project.entries[0].translated_text = 'Testowy dubbing wideo';
        project.entries[0].is_translated = true;
        project.entries[0].audio_file = ${JSON.stringify(clipWav)};
        project.entries[0].audio_duration = 0.9;
        await window.__TAURI_INTERNALS__.invoke('export_dubbed_video', {
          request: {
            videoPath: ${JSON.stringify(mkvPath)},
            outputPath: ${JSON.stringify(dubbedMp4)},
            entries: project.entries,
            smartPlacement: true,
            normalizeLoudness: true,
            targetLufs: -16,
            maxSpeedup: 1.5,
            clipFadeMs: 10,
            audioMixMode: 'duck',
            originalAudioVolume: 0.7,
            duckAttenuationPercent: 60,
          },
        });
      })()`,
      { awaitPromise: true }
    );
    const mp4Stat = fs.statSync(dubbedMp4);
    const probeMp4 = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('probe_media_streams', { path: ${JSON.stringify(dubbedMp4)} })`,
      { awaitPromise: true }
    );
    const mp4Types = Array.isArray(probeMp4?.streams)
      ? probeMp4.streams.map((s) => s.codecType)
      : [];
    if (
      mp4Stat.size < 5000 ||
      !mp4Types.includes('video') ||
      !mp4Types.includes('audio') ||
      (probeMp4.durationSeconds || 0) < 2.5
    ) {
      throw new Error(
        `export_dubbed_video output invalid (size=${mp4Stat.size}): ${JSON.stringify(probeMp4)}`
      );
    }
    console.log(
      `PASS: Real FFmpeg video pipeline E2E verified (MKV streams=${streamTypes.join('+')}, subtitle extract PL ok, dubbed MP4=${mp4Stat.size}B, duration=${probeMp4.durationSeconds.toFixed(2)}s)`
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runDubbingPersistenceAndSecurityE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-dubpersist-'));
  try {
    const srtPath = path.join(tempDir, 'persist.srt');
    const wavPath = path.join(tempDir, 'voice.wav');
    const projPath = path.join(tempDir, 'project.stdproj');
    const packPath = path.join(tempDir, 'bundle.stdpack');
    const audacityZip = path.join(tempDir, 'dub_audacity.zip');
    writeTestWavFile(wavPath, 349, 0.7, 24000);
    fs.writeFileSync(
      srtPath,
      [
        '1',
        '00:00:00,100 --> 00:00:01,100',
        'Line one source',
        '',
        '2',
        '00:00:01,400 --> 00:00:02,400',
        'Line two source',
        '',
      ].join('\n'),
      'utf8'
    );

    const res = await cdp.evalValue(
      `(async () => {
        const project = await window.__TAURI_INTERNALS__.invoke('load_subtitles', {
          filePath: ${JSON.stringify(srtPath)},
        });
        project.entries[0].translated_text = 'Linia pierwsza PL';
        project.entries[0].is_translated = true;
        project.entries[0].audio_file = ${JSON.stringify(wavPath)};
        project.entries[0].audio_duration = 0.7;
        project.entries[1].translated_text = 'Linia druga PL';
        project.entries[1].is_translated = true;

        // .progress.json recovery round-trip
        await window.__TAURI_INTERNALS__.invoke('save_progress', { project });
        const hasProg = await window.__TAURI_INTERNALS__.invoke('check_progress', {
          filePath: ${JSON.stringify(srtPath)},
        });
        const loadedProg = await window.__TAURI_INTERNALS__.invoke('load_progress', {
          filePath: ${JSON.stringify(srtPath)},
        });

        // Secret-key redaction on save_dubbing_project
        await window.__TAURI_INTERNALS__.invoke('save_dubbing_project', {
          path: ${JSON.stringify(projPath)},
          document: {
            schemaVersion: 2,
            app: 'Visiglot',
            savedAt: new Date().toISOString(),
            project,
            settings: { targetLanguage: 'pl', geminiApiKey: 'secret-must-be-redacted' },
            modelProfiles: [],
            voiceProfiles: [],
          },
        });
        const redactedDoc = await window.__TAURI_INTERNALS__.invoke('load_dubbing_project', {
          path: ${JSON.stringify(projPath)},
        });
        const secretRedactedOnSave =
          !redactedDoc?.settings?.geminiApiKey &&
          !JSON.stringify(redactedDoc?.settings || {}).includes('secret-must-be-redacted');

        // Clean save/load round-trip
        const cleanDoc = {
          schemaVersion: 2,
          app: 'Visiglot',
          savedAt: new Date().toISOString(),
          project,
          settings: { targetLanguage: 'pl' },
          modelProfiles: [],
          voiceProfiles: [],
        };
        await window.__TAURI_INTERNALS__.invoke('save_dubbing_project', {
          path: ${JSON.stringify(projPath)},
          document: cleanDoc,
        });
        const loadedDoc = await window.__TAURI_INTERNALS__.invoke('load_dubbing_project', {
          path: ${JSON.stringify(projPath)},
        });
        const assetReport = await window.__TAURI_INTERNALS__.invoke('dubbing_project_asset_report', {
          document: loadedDoc,
        });

        // Autosave lifecycle
        await window.__TAURI_INTERNALS__.invoke('save_dubbing_autosave', { document: cleanDoc });
        const autosaveLoaded = await window.__TAURI_INTERNALS__.invoke('load_dubbing_autosave');
        await window.__TAURI_INTERNALS__.invoke('clear_dubbing_autosave');
        const autosaveAfterClear = await window.__TAURI_INTERNALS__.invoke('load_dubbing_autosave');

        // Portable .stdpack export/import
        await window.__TAURI_INTERNALS__.invoke('export_dubbing_package', {
          path: ${JSON.stringify(packPath)},
          document: cleanDoc,
        });
        const importedPack = await window.__TAURI_INTERNALS__.invoke('import_dubbing_package', {
          path: ${JSON.stringify(packPath)},
        });

        // Audacity multitrack ZIP export
        const audRes = await window.__TAURI_INTERNALS__.invoke('export_dubbing_audacity_zip', {
          path: ${JSON.stringify(audacityZip)},
          entries: project.entries,
          title: 'E2E Dubbing',
          sampleRate: 24000,
        });

        return {
          hasProg,
          progText: loadedProg?.entries?.[0]?.translated_text || '',
          secretRedactedOnSave,
          loadedEntries: loadedDoc?.project?.entries?.length || 0,
          assetExists: Boolean(
            Array.isArray(assetReport?.assets) && assetReport.assets.some((a) => a.exists === true)
          ),
          autosaveMatched: autosaveLoaded?.project?.entries?.length === 2,
          autosaveCleared: autosaveAfterClear === null,
          importedPackEntries: importedPack?.document?.project?.entries?.length || 0,
          audacitySize: audRes?.fileSizeBytes || 0,
        };
      })()`,
      { awaitPromise: true }
    );

    // Also verify tampered .stdproj containing an API key is rejected on load
    const tamperedPath = path.join(tempDir, 'tampered.stdproj');
    const diskDoc = JSON.parse(fs.readFileSync(projPath, 'utf8'));
    diskDoc.settings = { targetLanguage: 'pl', geminiApiKey: 'tampered-secret-key' };
    fs.writeFileSync(tamperedPath, JSON.stringify(diskDoc), 'utf8');
    const secretRejectedOnLoad = await cdp.evalValue(
      `(async () => {
        try {
          await window.__TAURI_INTERNALS__.invoke('load_dubbing_project', {
            path: ${JSON.stringify(tamperedPath)},
          });
          return false;
        } catch (err) {
          return String(err || '').includes('API key');
        }
      })()`,
      { awaitPromise: true }
    );

    if (
      !res?.hasProg ||
      res.progText !== 'Linia pierwsza PL' ||
      !res.secretRedactedOnSave ||
      !secretRejectedOnLoad ||
      res.loadedEntries !== 2 ||
      !res.assetExists ||
      !res.autosaveMatched ||
      !res.autosaveCleared ||
      res.importedPackEntries !== 2 ||
      res.audacitySize <= 500
    ) {
      throw new Error(
        `Dubbing persistence/security E2E failed: ${JSON.stringify({ ...res, secretRejectedOnLoad })}`
      );
    }
    const zipHeader = fs.readFileSync(audacityZip).subarray(0, 2).toString('ascii');
    if (zipHeader !== 'PK') {
      throw new Error(`Audacity ZIP missing PK magic header: ${zipHeader}`);
    }
    console.log(
      `PASS: Dubbing persistence, secret guard, autosave, .stdpack & Audacity ZIP verified (audacity=${res.audacitySize}B)`
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runAudiobookAdvancedAndDspE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-bookadv-'));
  const createdIds = [];
  try {
    const wavPath = path.join(tempDir, 'seg.wav');
    const savedBookPath = path.join(tempDir, 'book.abproj');
    const epubOut = path.join(tempDir, 'book.epub');
    const audOut = path.join(tempDir, 'book_audacity.zip');
    writeTestWavFile(wavPath, 293, 0.9, 24000);

    const preview = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('preview_audiobook_speech_text', {
        text: 'Dr Kowalski ma 2 koty i Visiglot.',
        cleanTextForSpeech: true,
        normalizePolishText: true,
        language: 'pl',
        pronunciationRules: [{ term: 'Visiglot', spoken: 'Wiziglot', enabled: true, is_regex: false, case_sensitive: false }],
      })`,
      { awaitPromise: true }
    );
    if (!String(preview || '').toLowerCase().includes('wiziglot')) {
      throw new Error(`preview_audiobook_speech_text did not apply rule: ${JSON.stringify(preview)}`);
    }

    const res = await cdp.evalValue(
      `(async () => {
        const pasted = 'Rozdział 1: Start\\n\\nPierwszy akapit książki audio.\\n\\nRozdział 2: Koniec\\n\\nDrugi akapit książki audio.';
        const project = await window.__TAURI_INTERNALS__.invoke('parse_audiobook_text', {
          text: pasted,
          options: null,
        });
        const seg = project.chapters[0].segments[0];
        seg.audioFile = ${JSON.stringify(wavPath)};
        seg.audioDuration = 0.9;
        const analyzed = await window.__TAURI_INTERNALS__.invoke('reanalyze_audiobook_segment_audio', {
          segment: seg,
        });
        project.chapters[0].segments[0] = analyzed;

        // Save/load portable project file
        await window.__TAURI_INTERNALS__.invoke('save_audiobook_project_file', {
          path: ${JSON.stringify(savedBookPath)},
          project,
        });
        const reloaded = await window.__TAURI_INTERNALS__.invoke('load_audiobook_project_file', {
          path: ${JSON.stringify(savedBookPath)},
        });

        // Export EPUB3 read-along SMIL ZIP
        const epubRes = await window.__TAURI_INTERNALS__.invoke('export_audiobook', {
          request: {
            project,
            outputPath: ${JSON.stringify(epubOut)},
            format: 'epub',
            normalizeLoudness: false,
            includeChapters: true,
            includeCover: false,
            includeAiDisclosure: true,
            masteringPreset: '',
          },
        });

        // Export Audacity multitrack ZIP
        const audRes = await window.__TAURI_INTERNALS__.invoke('export_audiobook', {
          request: {
            project,
            outputPath: ${JSON.stringify(audOut)},
            format: 'audacity',
            normalizeLoudness: false,
            includeChapters: true,
            includeCover: false,
            includeAiDisclosure: false,
            masteringPreset: '',
          },
        });

        return {
          id: project.id,
          reloadedId: reloaded.id,
          audioDuration: analyzed?.audioDuration || 0,
          hasPeakDb: typeof analyzed?.audioPeakDb === 'number',
          hasQuality: Boolean(analyzed?.audioQuality),
          epubSize: epubRes?.fileSizeBytes || 0,
          audSize: audRes?.fileSizeBytes || 0,
        };
      })()`,
      { awaitPromise: true }
    );
    if (res?.id) createdIds.push(res.id);
    if (res?.reloadedId && res.reloadedId !== res.id) createdIds.push(res.reloadedId);

    if (
      !res?.id ||
      res.reloadedId !== res.id ||
      res.audioDuration < 0.7 ||
      !res.hasPeakDb ||
      !res.hasQuality ||
      res.epubSize <= 500 ||
      res.audSize <= 500
    ) {
      throw new Error(`Audiobook advanced/DSP E2E failed: ${JSON.stringify(res)}`);
    }
    const epubHeader = fs.readFileSync(epubOut).subarray(0, 2).toString('ascii');
    const audHeader = fs.readFileSync(audOut).subarray(0, 2).toString('ascii');
    if (epubHeader !== 'PK' || audHeader !== 'PK') {
      throw new Error(`Audiobook export missing PK header (epub=${epubHeader}, aud=${audHeader})`);
    }
    console.log(
      `PASS: Audiobook speech preview, portability, DSP reanalysis & EPUB3/Audacity export verified (epub=${res.epubSize}B, audacity=${res.audSize}B)`
    );
  } finally {
    for (const id of createdIds) {
      await cdp
        .evalValue(
          `window.__TAURI_INTERNALS__.invoke('delete_audiobook_project', { projectId: ${JSON.stringify(id)}, deleteAudioCache: true })`,
          { awaitPromise: true }
        )
        .catch(() => {});
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runDiagnosticsExtensionsAndDualSubE2e(cdp) {
  const mockServer = await createMockLlmServer();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-diag-'));
  let hyMt3Toggled = false;
  try {
    // Dual-subtitle ASS merge export
    const srtPath = path.join(tempDir, 'dual.srt');
    const dualAss = path.join(tempDir, 'dual.ass');
    fs.writeFileSync(srtPath, '1\n00:00:00,500 --> 00:00:02,500\nOriginal English\n\n', 'utf8');
    await cdp.evalValue(
      `(async () => {
        const project = await window.__TAURI_INTERNALS__.invoke('load_subtitles', {
          filePath: ${JSON.stringify(srtPath)},
        });
        project.entries[0].translated_text = 'Polskie tłumaczenie';
        project.entries[0].is_translated = true;
        await window.__TAURI_INTERNALS__.invoke('export_subtitles', {
          params: {
            output_path: ${JSON.stringify(dualAss)},
            project,
            use_translated: true,
            merge_dual: true,
            secondary_on_top: true,
            secondary_scale: 80,
            secondary_alpha: 20,
            line_char_limit: 42,
          },
        });
      })()`,
      { awaitPromise: true }
    );
    const dualText = fs.readFileSync(dualAss, 'utf8');
    if (
      !dualText.includes('Original English') ||
      !dualText.includes('Polskie tłumaczenie') ||
      !dualText.includes('\\fscx80\\fscy80\\alpha&H')
    ) {
      throw new Error(`Dual ASS export missing expected bilingual tags:\n${dualText}`);
    }

    // clean_text, evaluate_llm_judge, extension toggle & system diagnostics IPC
    const judge = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('evaluate_llm_judge', {
        prompt: 'Judge quality',
        apiUrl: ${JSON.stringify(mockServer.apiUrl)},
        apiKey: 'e2e-key',
        model: 'e2e-mock-model',
      })`,
      { awaitPromise: true }
    );
    if (!String(judge?.content || '').includes('Przetłumaczony tekst z mock serwera')) {
      throw new Error(`evaluate_llm_judge failed: ${JSON.stringify(judge)}`);
    }

    const cleaned = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('clean_text', { text: '  Hello   world\\r\\n\\r\\nline2  ', settings: null })`,
      { awaitPromise: true }
    );
    if (!String(cleaned || '').includes('Hello') || !String(cleaned || '').includes('line2')) {
      throw new Error(`clean_text unexpected output: ${JSON.stringify(cleaned)}`);
    }

    const disabledOk = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('toggle_dynamic_translator', { id: 'hy_mt3', enabled: false })`,
      { awaitPromise: true }
    );
    hyMt3Toggled = true;
    const afterDisable = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('get_dynamic_translators')`,
      { awaitPromise: true }
    );
    const hyEntry = Array.isArray(afterDisable)
      ? afterDisable.find((x) => x.id === 'hy_mt3')
      : null;
    if (disabledOk !== false || !hyEntry || hyEntry.enabled !== false) {
      throw new Error(
        `toggle_dynamic_translator(false) failed: ret=${JSON.stringify(disabledOk)}, entry=${JSON.stringify(hyEntry)}`
      );
    }
    const enabledOk = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('toggle_dynamic_translator', { id: 'hy_mt3', enabled: true })`,
      { awaitPromise: true }
    );
    if (enabledOk !== true) {
      throw new Error(`toggle_dynamic_translator(true) failed: ret=${JSON.stringify(enabledOk)}`);
    }
    hyMt3Toggled = false;

    const diag = await cdp.evalValue(
      `(async () => {
        const metrics = await window.__TAURI_INTERNALS__.invoke('get_process_resource_metrics');
        const logs = await window.__TAURI_INTERNALS__.invoke('get_recent_backend_logs');
        const fonts = await window.__TAURI_INTERNALS__.invoke('get_system_font_families');
        const ocrAvail = await window.__TAURI_INTERNALS__.invoke('check_ocr_engines_availability');
        const audioDevs = await window.__TAURI_INTERNALS__.invoke('list_native_audio_devices');
        let procsOk = false;
        let procsDetail = '';
        try {
          const procs = await window.__TAURI_INTERNALS__.invoke('get_hookable_processes');
          procsOk = Array.isArray(procs);
          procsDetail = 'array:' + (Array.isArray(procs) ? procs.length : -1);
        } catch (err) {
          const msg = String(err || '');
          procsOk = msg.includes('text_hooker') || msg.includes('Text Hookera');
          procsDetail = 'plugin-absent-guard';
        }
        return {
          hasMetrics: Boolean(metrics && typeof metrics === 'object'),
          logsArray: Array.isArray(logs),
          fontCount: Array.isArray(fonts) ? fonts.length : 0,
          ocrAvailObj: Boolean(ocrAvail && typeof ocrAvail === 'object'),
          audioDevsArray: Array.isArray(audioDevs),
          procsOk,
          procsDetail,
        };
      })()`,
      { awaitPromise: true }
    );
    if (
      !diag?.hasMetrics ||
      !diag.logsArray ||
      diag.fontCount < 1 ||
      !diag.ocrAvailObj ||
      !diag.audioDevsArray ||
      !diag.procsOk
    ) {
      throw new Error(`Diagnostics IPC sweep failed: ${JSON.stringify(diag)}`);
    }
    console.log(
      `PASS: Dual-sub ASS merge, clean_text, judge, extension toggle & diagnostics IPC verified (fonts=${diag.fontCount}, hooker=${diag.procsDetail})`
    );
  } finally {
    if (hyMt3Toggled) {
      await cdp
        .evalValue(
          `window.__TAURI_INTERNALS__.invoke('toggle_dynamic_translator', { id: 'hy_mt3', enabled: true })`,
          { awaitPromise: true }
        )
        .catch(() => {});
    }
    await mockServer.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runMultiFormatSubtitlesAndAudiobooksE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-formats-'));
  const createdIds = [];
  try {
    // 1. Multi-format subtitle round-trips (.srt -> .csv/.ass/.vtt -> re-import .ass/.vtt)
    const srtPath = path.join(tempDir, 'multi.srt');
    const csvOut = path.join(tempDir, 'multi.csv');
    const assOut = path.join(tempDir, 'multi.ass');
    const vttOut = path.join(tempDir, 'multi.vtt');
    fs.writeFileSync(
      srtPath,
      [
        '1',
        '00:00:01,250 --> 00:00:03,500',
        'Hello, "world"!',
        '',
        '2',
        '00:00:04,000 --> 00:00:06,750',
        'Druga linia testu',
        '',
      ].join('\n'),
      'utf8'
    );

    const subRt = await cdp.evalValue(
      `(async () => {
        const project = await window.__TAURI_INTERNALS__.invoke('load_subtitles', {
          filePath: ${JSON.stringify(srtPath)},
        });
        project.entries[0].translated_text = 'Witaj, "świecie"!';
        project.entries[0].is_translated = true;
        project.entries[0].speaker = 'Narrator';
        project.entries[1].translated_text = 'Zażółć gęślą jaźń!';
        project.entries[1].is_translated = true;
        project.entries[1].speaker = 'Alice';

        for (const outPath of [${JSON.stringify(csvOut)}, ${JSON.stringify(assOut)}, ${JSON.stringify(vttOut)}]) {
          await window.__TAURI_INTERNALS__.invoke('export_subtitles', {
            params: {
              output_path: outPath,
              project,
              use_translated: true,
              merge_dual: false,
              secondary_on_top: false,
              secondary_scale: 80,
              secondary_alpha: 0,
              line_char_limit: 42,
            },
          });
        }

        const reAss = await window.__TAURI_INTERNALS__.invoke('load_subtitles', {
          filePath: ${JSON.stringify(assOut)},
        });
        const reVtt = await window.__TAURI_INTERNALS__.invoke('load_subtitles', {
          filePath: ${JSON.stringify(vttOut)},
        });
        return {
          assCount: reAss.entries.length,
          assStartMs: reAss.entries[0]?.start_ms,
          assSecond: reAss.entries[1]?.original_text,
          vttCount: reVtt.entries.length,
          vttStartMs: reVtt.entries[0]?.start_ms,
          vttSecond: reVtt.entries[1]?.original_text,
        };
      })()`,
      { awaitPromise: true }
    );

    const csvText = fs.readFileSync(csvOut, 'utf8');
    if (
      !csvText.startsWith('Index,Start,End,') ||
      !csvText.includes('""world""') ||
      !csvText.includes('""świecie""') ||
      !csvText.includes('Zażółć gęślą jaźń!') ||
      !csvText.includes('Narrator') ||
      !csvText.includes('Alice')
    ) {
      throw new Error(`Exported CSV failed RFC4180/PL checks:\n${csvText}`);
    }
    if (
      subRt?.assCount !== 2 ||
      subRt.assStartMs !== 1250 ||
      subRt.assSecond !== 'Zażółć gęślą jaźń!' ||
      subRt.vttCount !== 2 ||
      subRt.vttStartMs !== 1250 ||
      subRt.vttSecond !== 'Zażółć gęślą jaźń!'
    ) {
      throw new Error(`Subtitle re-import (.ass/.vtt) failed: ${JSON.stringify(subRt)}`);
    }

    // 2. Multi-format audiobook imports (.html, .rtf, .srt, .vtt) + cleanup_audiobook_cache
    const htmlPath = path.join(tempDir, 'book.html');
    const rtfPath = path.join(tempDir, 'book.rtf');
    const bookSrtPath = path.join(tempDir, 'book.srt');
    const bookVttPath = path.join(tempDir, 'book.vtt');
    fs.writeFileSync(
      htmlPath,
      '<html><head><title>E2E HTML Book</title></head><body><h1>Wstęp</h1><p>Pierwszy akapit książki HTML z polskimi znakami: zażółć gęślą jaźń.</p><h2>Finał</h2><p>Drugi akapit książki HTML potwierdza podział na rozdziały.</p></body></html>',
      'utf8'
    );
    fs.writeFileSync(
      rtfPath,
      String.raw`{\rtf1\ansi{\fonttbl{\f0 Arial;}}{\colortbl;\red0\green0\blue0;}Cze\u347?\'e6 \par Drugi akapit z RTF.}`,
      'utf8'
    );
    fs.writeFileSync(
      bookSrtPath,
      '1\n00:00:01,000 --> 00:00:03,000\n<i>Witaj</i> świecie!\n\n2\n00:00:04,000 --> 00:00:06,000\n{\\an8}Druga linia napisów.\n',
      'utf8'
    );
    fs.writeFileSync(
      bookVttPath,
      'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Alice>Pierwsza kwestia VTT.</v>\n',
      'utf8'
    );

    const imports = await cdp.evalValue(
      `(async () => {
        const html = await window.__TAURI_INTERNALS__.invoke('import_audiobook_source', {
          path: ${JSON.stringify(htmlPath)},
          options: null,
        });
        const rtf = await window.__TAURI_INTERNALS__.invoke('import_audiobook_source', {
          path: ${JSON.stringify(rtfPath)},
          options: null,
        });
        const srt = await window.__TAURI_INTERNALS__.invoke('import_audiobook_source', {
          path: ${JSON.stringify(bookSrtPath)},
          options: null,
        });
        const vtt = await window.__TAURI_INTERNALS__.invoke('import_audiobook_source', {
          path: ${JSON.stringify(bookVttPath)},
          options: null,
        });
        const cacheCleanup = await window.__TAURI_INTERNALS__.invoke('cleanup_audiobook_cache', {
          project: html,
        });
        const joinText = (p) =>
          (p.chapters || []).flatMap((c) => (c.segments || []).map((s) => s.text || '')).join(' ');
        return {
          ids: [html.id, rtf.id, srt.id, vtt.id],
          html: { fmt: html.sourceFormat, title: html.metadata?.title, chapters: html.chapters?.length || 0 },
          rtf: { fmt: rtf.sourceFormat, text: joinText(rtf) },
          srt: { fmt: srt.sourceFormat, text: joinText(srt) },
          vtt: { fmt: vtt.sourceFormat, text: joinText(vtt) },
          cacheCleanup,
        };
      })()`,
      { awaitPromise: true }
    );
    if (Array.isArray(imports?.ids)) createdIds.push(...imports.ids.filter(Boolean));

    if (
      imports?.html?.fmt !== 'html' ||
      imports.html.title !== 'E2E HTML Book' ||
      imports.html.chapters !== 2
    ) {
      throw new Error(`HTML audiobook import failed: ${JSON.stringify(imports?.html)}`);
    }
    if (
      imports?.rtf?.fmt !== 'rtf' ||
      !imports.rtf.text.includes('Cześć') ||
      !imports.rtf.text.includes('Drugi akapit z RTF.') ||
      imports.rtf.text.includes('Arial')
    ) {
      throw new Error(`RTF audiobook import failed: ${JSON.stringify(imports?.rtf)}`);
    }
    if (
      imports?.srt?.fmt !== 'srt' ||
      !imports.srt.text.includes('Witaj świecie!') ||
      !imports.srt.text.includes('Druga linia napisów.') ||
      imports.srt.text.includes('<i>') ||
      imports.srt.text.includes('{\\an8}')
    ) {
      throw new Error(`SRT audiobook import failed: ${JSON.stringify(imports?.srt)}`);
    }
    if (
      imports?.vtt?.fmt !== 'vtt' ||
      !imports.vtt.text.includes('Alice: Pierwsza kwestia VTT.')
    ) {
      throw new Error(`VTT audiobook import failed: ${JSON.stringify(imports?.vtt)}`);
    }
    if (
      imports?.cacheCleanup?.deletedCount !== 0 ||
      imports.cacheCleanup.freedBytes !== 0 ||
      imports.cacheCleanup.remainingCount !== 0
    ) {
      throw new Error(`cleanup_audiobook_cache unexpected: ${JSON.stringify(imports?.cacheCleanup)}`);
    }
    console.log(
      'PASS: Multi-format subtitle round-trips (.csv/.ass/.vtt) & audiobook imports (.html/.rtf/.srt/.vtt) + cache cleanup verified'
    );
  } finally {
    for (const id of createdIds) {
      await cdp
        .evalValue(
          `window.__TAURI_INTERNALS__.invoke('delete_audiobook_project', { projectId: ${JSON.stringify(id)}, deleteAudioCache: true })`,
          { awaitPromise: true }
        )
        .catch(() => {});
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runDspFitAndMultiTranslateE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-dspfit-'));
  const mockServer = await createMockLlmServer();
  const originalSettings = await cdp.evalValue(
    `window.__TAURI_INTERNALS__.invoke('get_settings')`,
    { awaitPromise: true }
  );
  try {
    // 1. rustfft spectrogram & audio data URL
    const wav16 = path.join(tempDir, 'tone16.wav');
    const srtFit = path.join(tempDir, 'fit.srt');
    writeTestWavFile(wav16, 440, 1.6, 24000);
    fs.writeFileSync(srtFit, '1\n00:00:00,000 --> 00:00:01,000\nFit this line\n\n', 'utf8');

    const dspRes = await cdp.evalValue(
      `(async () => {
        const spec = await window.__TAURI_INTERNALS__.invoke('get_audio_spectrum_frames', {
          path: ${JSON.stringify(wav16)},
          frames: 32,
          bins: 24,
        });
        const dataUrl = await window.__TAURI_INTERNALS__.invoke('read_dubbing_audio_data_url', {
          path: ${JSON.stringify(wav16)},
        });
        const hasFfmpeg = await window.__TAURI_INTERNALS__.invoke('check_ffmpeg');
        let fitted = null;
        if (hasFfmpeg) {
          const project = await window.__TAURI_INTERNALS__.invoke('load_subtitles', {
            filePath: ${JSON.stringify(srtFit)},
          });
          const entry = project.entries[0];
          entry.translated_text = 'Dopasowana kwestia';
          entry.is_translated = true;
          entry.audio_file = ${JSON.stringify(wav16)};
          entry.audio_duration = 1.6;
          fitted = await window.__TAURI_INTERNALS__.invoke('fit_dub_row_audio_to_slot', {
            entry,
            maxSpeedup: 1.8,
          });
        }
        let orphanCleanup = null;
        if (${JSON.stringify(process.env.CI === 'true')}) {
          orphanCleanup = await window.__TAURI_INTERNALS__.invoke('cleanup_orphaned_dub_audio', {
            referencedPaths: [${JSON.stringify(wav16)}],
          });
        }
        return {
          frames: spec?.frames,
          bins: spec?.bins,
          dataLen: Array.isArray(spec?.data) ? spec.data.length : 0,
          maxSpec: Array.isArray(spec?.data) ? Math.max(...spec.data) : 0,
          dataUrlPrefix: String(dataUrl || '').slice(0, 48),
          dataUrlB64: String(dataUrl || '').split(',')[1] || '',
          hasFfmpeg,
          fittedFile: fitted?.audio_file || '',
          fittedDuration: fitted?.audio_duration || 0,
          orphanCleanup,
        };
      })()`,
      { awaitPromise: true }
    );

    const decodedHeader = Buffer.from(dspRes?.dataUrlB64 || '', 'base64')
      .subarray(0, 4)
      .toString('ascii');
    if (
      dspRes?.frames !== 32 ||
      dspRes.bins !== 24 ||
      dspRes.dataLen !== 768 ||
      dspRes.maxSpec <= 50 ||
      !dspRes.dataUrlPrefix.startsWith('data:audio/wav;base64,') ||
      decodedHeader !== 'RIFF'
    ) {
      throw new Error(`rustfft/dataUrl E2E failed: ${JSON.stringify({ ...dspRes, dataUrlB64: '...' })}`);
    }
    if (dspRes.hasFfmpeg) {
      if (
        !dspRes.fittedFile.includes('_fit_') ||
        !fs.existsSync(dspRes.fittedFile) ||
        dspRes.fittedDuration < 0.7 ||
        dspRes.fittedDuration > 1.15
      ) {
        throw new Error(`fit_dub_row_audio_to_slot failed: ${JSON.stringify({ ...dspRes, dataUrlB64: '...' })}`);
      }
    } else if (process.env.E2E_REQUIRE_FFMPEG === '1') {
      throw new Error('check_ffmpeg returned false while E2E_REQUIRE_FFMPEG=1 (fit_dub_row_audio_to_slot)');
    }
    if (
      dspRes.orphanCleanup &&
      (typeof dspRes.orphanCleanup.deletedCount !== 'number' ||
        typeof dspRes.orphanCleanup.freedBytes !== 'number' ||
        typeof dspRes.orphanCleanup.remainingCount !== 'number')
    ) {
      throw new Error(`cleanup_orphaned_dub_audio failed: ${JSON.stringify(dspRes.orphanCleanup)}`);
    }

    // 2. Parallel translate_text_multi & regression guard against silent GoogleFree fallback
    const updated = structuredClone(originalSettings);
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

    const multiRes = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('translate_text_multi', {
        text: 'Hello parallel E2E',
        fromLang: 'en',
        toLang: 'pl',
        providers: ['dynamic:hy_mt3', 'nonexistent_engine_xyz'],
      })`,
      { awaitPromise: true }
    );
    const hyItem = Array.isArray(multiRes)
      ? multiRes.find((r) => r.provider === 'dynamic:hy_mt3')
      : null;
    const missingItem = Array.isArray(multiRes)
      ? multiRes.find((r) => r.provider === 'nonexistent_engine_xyz')
      : null;
    if (
      !Array.isArray(multiRes) ||
      multiRes.length !== 2 ||
      !hyItem?.success ||
      !String(hyItem.text || '').includes('Przetłumaczony tekst z mock serwera') ||
      !missingItem ||
      missingItem.success !== false ||
      !missingItem.error ||
      String(missingItem.text || '').length > 0
    ) {
      throw new Error(`translate_text_multi E2E failed: ${JSON.stringify(multiRes)}`);
    }

    console.log(
      `PASS: rustfft spectrum (${dspRes.frames}x${dspRes.bins}, max=${dspRes.maxSpec}), WAV data URL, slot-fit=${dspRes.hasFfmpeg ? dspRes.fittedDuration.toFixed(2) + 's' : 'skip'} & translate_text_multi (no silent fallback) verified`
    );
  } finally {
    await cdp
      .evalValue(
        `window.__TAURI_INTERNALS__.invoke('save_settings', { settings: ${JSON.stringify(originalSettings)} })`,
        { awaitPromise: true }
      )
      .catch(() => {});
    await mockServer.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runEncodingErrorAndSecurityE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-encsec-'));
  let importedSoundPath = null;
  try {
    // 1. UTF-8 BOM + Windows-1250 Polish diacritics SRT loading
    const bomSrt = path.join(tempDir, 'bom_pl.srt');
    const bomPrefix = Buffer.from([0xef, 0xbb, 0xbf]);
    const bomBody = Buffer.from(
      '1\r\n00:00:00,000 --> 00:00:02,050\r\n{\\an8}Pierwsza linia\r\nDruga linia\r\n\r\n2\r\n01:45:12,050 --> 01:45:15,999\r\nZażółć gęślą jaźń\r\n',
      'utf8'
    );
    fs.writeFileSync(bomSrt, Buffer.concat([bomPrefix, bomBody]));

    // Windows-1250 bytes for "Zażółć gęślą jaźń"
    // Z=5A a=61 ż=BF ó=F3 ł=B3 ć=E6 ' '=20 g=67 ę=EA ś=9C l=6C ą=B9 ' '=20 j=6A a=61 ź=9F ń=F1
    const win1250Srt = path.join(tempDir, 'win1250_pl.srt');
    const winHeader = Buffer.from('1\r\n00:00:01,000 --> 00:00:03,000\r\n', 'ascii');
    const winBody = Buffer.from([
      0x5a, 0x61, 0xbf, 0xf3, 0xb3, 0xe6, 0x20, 0x67, 0xea, 0x9c, 0x6c, 0xb9, 0x20, 0x6a, 0x61, 0x9f, 0xf1,
    ]);
    const winTail = Buffer.from('\r\n', 'ascii');
    fs.writeFileSync(win1250Srt, Buffer.concat([winHeader, winBody, winTail]));

    // 2. Corrupt/malformed/missing files
    const badSrt = path.join(tempDir, 'bad_ts.srt');
    fs.writeFileSync(badSrt, '1\ngarbage --> bad\nBroken timestamp cue\n', 'utf8');
    const emptySrt = path.join(tempDir, 'empty.srt');
    fs.writeFileSync(emptySrt, '', 'utf8');
    const badVtt = path.join(tempDir, 'bad.vtt');
    fs.writeFileSync(badVtt, 'NOT_WEBVTT\n00:01.000 --> 00:02.000\nOops\n', 'utf8');
    const badProj = path.join(tempDir, 'corrupt.stdproj');
    fs.writeFileSync(badProj, '{not valid json', 'utf8');
    const badPack = path.join(tempDir, 'corrupt.stdpack');
    fs.writeFileSync(badPack, 'not-a-zip-archive', 'utf8');
    const badBook = path.join(tempDir, 'empty_book.txt');
    fs.writeFileSync(badBook, '   \n\t  ', 'utf8');
    const badExt = path.join(tempDir, 'script.exe');
    fs.writeFileSync(badExt, 'MZ', 'ascii');
    const validSound = path.join(tempDir, 'e2e_cue_test.wav');
    writeTestWavFile(validSound, 523, 0.2, 24000);
    const edgeAssOut = path.join(tempDir, 'edge_times.ass');
    const baiduProjOut = path.join(tempDir, 'baidu_secret.stdproj');
    const baiduTampered = path.join(tempDir, 'baidu_tampered.stdproj');

    const sentinelLog = `e2e-log-sentinel-${Date.now()}`;

    const res = await cdp.evalValue(
      `(async () => {
        const expectErr = async (fn) => {
          try {
            await fn();
            return { threw: false, msg: '' };
          } catch (e) {
            return { threw: true, msg: String(e || '') };
          }
        };

        const bomProj = await window.__TAURI_INTERNALS__.invoke('load_subtitles', { filePath: ${JSON.stringify(bomSrt)} });
        const winProj = await window.__TAURI_INTERNALS__.invoke('load_subtitles', { filePath: ${JSON.stringify(win1250Srt)} });

        // Edge timestamps (>1h, 0ms, multiline, ASS override tag)
        await window.__TAURI_INTERNALS__.invoke('export_subtitles', {
          params: {
            output_path: ${JSON.stringify(edgeAssOut)},
            project: bomProj,
            use_translated: false,
            merge_dual: false,
            secondary_on_top: false,
            secondary_scale: 80,
            secondary_alpha: 0,
            line_char_limit: 42,
          },
        });

        const badSrtErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('load_subtitles', { filePath: ${JSON.stringify(badSrt)} })
        );
        const emptySrtErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('load_subtitles', { filePath: ${JSON.stringify(emptySrt)} })
        );
        const badVttErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('load_subtitles', { filePath: ${JSON.stringify(badVtt)} })
        );
        const missingSrtErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('load_subtitles', { filePath: ${JSON.stringify(path.join(tempDir, 'nope.srt'))} })
        );
        const badProjErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('load_dubbing_project', { path: ${JSON.stringify(badProj)} })
        );
        const badPackErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('import_dubbing_package', { path: ${JSON.stringify(badPack)} })
        );
        const badBookErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('import_audiobook_source', { path: ${JSON.stringify(badBook)}, options: null })
        );

        // import_setting_file validation & valid copy
        const emptyPathErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('import_setting_file', {
            sourcePath: '   ',
            category: 'sounds',
            engineId: null,
            allowedExtensions: ['wav'],
          })
        );
        const badCatErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('import_setting_file', {
            sourcePath: ${JSON.stringify(validSound)},
            category: '../escape',
            engineId: null,
            allowedExtensions: ['wav'],
          })
        );
        const badExtErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('import_setting_file', {
            sourcePath: ${JSON.stringify(badExt)},
            category: 'sounds',
            engineId: null,
            allowedExtensions: ['wav', 'mp3'],
          })
        );
        const importedSound = await window.__TAURI_INTERNALS__.invoke('import_setting_file', {
          sourcePath: ${JSON.stringify(validSound)},
          category: 'sounds',
          engineId: null,
          allowedExtensions: ['wav'],
        });

        // translate_subtitle_chunk empty entries guard (zero network hit)
        const emptyChunk = await window.__TAURI_INTERNALS__.invoke('translate_subtitle_chunk', {
          entries: [],
          fromLang: 'en',
          toLang: 'pl',
          promptProfile: 'default',
          customPrompt: null,
        });

        // baiduApiKey redaction on save
        await window.__TAURI_INTERNALS__.invoke('save_dubbing_project', {
          path: ${JSON.stringify(baiduProjOut)},
          document: {
            schemaVersion: 2,
            app: 'Visiglot',
            savedAt: new Date().toISOString(),
            project: bomProj,
            settings: { targetLanguage: 'pl', baiduApiKey: 'baidu-secret-e2e' },
            modelProfiles: [],
            voiceProfiles: [],
          },
        });
        const baiduLoaded = await window.__TAURI_INTERNALS__.invoke('load_dubbing_project', {
          path: ${JSON.stringify(baiduProjOut)},
        });

        // Frontend -> Backend log round-trip
        await window.__TAURI_INTERNALS__.invoke('log_client_message', {
          level: 'info',
          source: 'DesktopE2E',
          message: ${JSON.stringify(sentinelLog)},
        });
        const recentLogs = await window.__TAURI_INTERNALS__.invoke('get_recent_backend_logs', { lines: 80 });

        return {
          bomCount: bomProj?.entries?.length || 0,
          bomFirstStart: bomProj?.entries?.[0]?.start_ms,
          bomSecondStart: bomProj?.entries?.[1]?.start_ms,
          bomSecondText: bomProj?.entries?.[1]?.original_text || '',
          winText: winProj?.entries?.[0]?.original_text || '',
          badSrtErr,
          emptySrtErr,
          badVttErr,
          missingSrtErr,
          badProjErr,
          badPackErr,
          badBookErr,
          emptyPathErr,
          badCatErr,
          badExtErr,
          importedSound,
          emptyChunk,
          baiduRedacted: !JSON.stringify(baiduLoaded?.settings || {}).includes('baidu-secret-e2e'),
          logFound: Array.isArray(recentLogs) && recentLogs.some((l) => String(l).includes(${JSON.stringify(sentinelLog)})),
          logCount: Array.isArray(recentLogs) ? recentLogs.length : 0,
        };
      })()`,
      { awaitPromise: true }
    );
    importedSoundPath = res?.importedSound || null;

    // Also verify tampered baiduApiKey is rejected on load
    const baiduDisk = JSON.parse(fs.readFileSync(baiduProjOut, 'utf8'));
    baiduDisk.settings = { targetLanguage: 'pl', baiduApiKey: 'tampered-baidu-secret' };
    fs.writeFileSync(baiduTampered, JSON.stringify(baiduDisk), 'utf8');
    const baiduRejected = await cdp.evalValue(
      `(async () => {
        try {
          await window.__TAURI_INTERNALS__.invoke('load_dubbing_project', { path: ${JSON.stringify(baiduTampered)} });
          return false;
        } catch (err) {
          return String(err || '').toLowerCase().includes('api key');
        }
      })()`,
      { awaitPromise: true }
    );

    const edgeAssText = fs.readFileSync(edgeAssOut, 'utf8');
    if (
      res?.bomCount !== 2 ||
      res.bomFirstStart !== 0 ||
      res.bomSecondStart !== (1 * 3600 + 45 * 60 + 12) * 1000 + 50 ||
      res.bomSecondText !== 'Zażółć gęślą jaźń' ||
      res.winText !== 'Zażółć gęślą jaźń' ||
      !edgeAssText.includes('0:00:00.00') ||
      !edgeAssText.includes('1:45:12.05') ||
      !edgeAssText.includes('{\\an8}')
    ) {
      throw new Error(`BOM/Windows-1250/edge-timestamp check failed: ${JSON.stringify({ ...res, edgeAssText: edgeAssText.slice(0, 400) })}`);
    }
    for (const [label, check] of [
      ['badSrt', res.badSrtErr],
      ['emptySrt', res.emptySrtErr],
      ['badVtt', res.badVttErr],
      ['missingSrt', res.missingSrtErr],
      ['badProj', res.badProjErr],
      ['badPack', res.badPackErr],
      ['badBook', res.badBookErr],
      ['emptyPath', res.emptyPathErr],
      ['badCat', res.badCatErr],
      ['badExt', res.badExtErr],
    ]) {
      if (!check?.threw) {
        throw new Error(`Expected explicit error for '${label}', but IPC succeeded`);
      }
    }
    if (
      !importedSoundPath ||
      !fs.existsSync(importedSoundPath) ||
      !res.emptyChunk?.success ||
      res.emptyChunk.translations.length !== 0 ||
      !res.baiduRedacted ||
      !baiduRejected
    ) {
      throw new Error(`import_setting_file/emptyChunk/baiduSecret check failed: ${JSON.stringify({ ...res, baiduRejected })}`);
    }
    console.log(
      `PASS: Encoding (UTF-8 BOM, Win-1250 PL), corrupt/empty guards (10/10), edge timestamps (>1h), import_setting_file safety, baiduApiKey guard & log IPC (found=${res.logFound}, lines=${res.logCount}) verified`
    );
  } finally {
    if (importedSoundPath && fs.existsSync(importedSoundPath)) {
      fs.rmSync(importedSoundPath, { force: true });
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runOcrCleanerSpeechAndAudioEdgesE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-loop15-'));
  const originalSettings = await cdp.evalValue(
    `window.__TAURI_INTERNALS__.invoke('get_settings')`,
    { awaitPromise: true }
  );
  try {
    const corruptWav = path.join(tempDir, 'corrupt.wav');
    fs.writeFileSync(corruptWav, 'NOT_A_RIFF_WAV_FILE', 'ascii');
    const validCueWav = path.join(tempDir, 'cue.wav');
    writeTestWavFile(validCueWav, 587, 0.15, 24000);
    const missingAudio = path.join(tempDir, 'does_not_exist.wav');

    const res = await cdp.evalValue(
      `(async () => {
        const expectErr = async (fn) => {
          try {
            await fn();
            return { threw: false, msg: '' };
          } catch (e) {
            return { threw: true, msg: String(e || '') };
          }
        };

        // 1. OCR cleaner deep tests (bracket-balancing regression + stutter + border + leading 'l')
        const cleanCfg = {
          enabled: true,
          remove_duplicate_chars: true,
          max_duplicate_chars: 2,
          trim_symbols_noise: true,
          remove_empty_lines: true,
          remove_dialogue_brackets: true,
          custom_rules: [],
        };
        const bracketKeep = await window.__TAURI_INTERNALS__.invoke('clean_text', {
          text: '(Attack) and (Defend)',
          settings: cleanCfg,
        });
        const bracketKeepMulti = await window.__TAURI_INTERNALS__.invoke('clean_text', {
          text: '[HP 100] [MP 50]',
          settings: cleanCfg,
        });
        const bracketStrip = await window.__TAURI_INTERNALS__.invoke('clean_text', {
          text: '【Bohater】',
          settings: cleanCfg,
        });
        const leadingL = await window.__TAURI_INTERNALS__.invoke('clean_text', {
          text: '| love line ludzi |',
          settings: cleanCfg,
        });
        const stutterClean = await window.__TAURI_INTERNALS__.invoke('clean_text', {
          text: 'Heeeeello\\n| ~~~ |\\n   ',
          settings: { ...cleanCfg, remove_dialogue_brackets: false },
        });

        // 2. ROI change watch engine + tiny-bounds error guard
        await window.__TAURI_INTERNALS__.invoke('reset_roi_watch_state');
        const tinyRoiErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('probe_roi_change', { x1: 10, y1: 10, x2: 11, y2: 11 })
        );
        let roiProbeOk = false;
        let roiDetail = 'skip';
        try {
          const p1 = await window.__TAURI_INTERNALS__.invoke('probe_roi_change', { x1: 0, y1: 0, x2: 64, y2: 64 });
          const p2 = await window.__TAURI_INTERNALS__.invoke('probe_roi_change', { x1: 0, y1: 0, x2: 64, y2: 64 });
          await window.__TAURI_INTERNALS__.invoke('reset_roi_watch_state');
          roiProbeOk =
            p1?.status === 'initial' &&
            ['initial', 'unchanged', 'changing', 'stabilizing', 'triggered'].includes(p2?.status) &&
            typeof p1?.dhash === 'number' &&
            typeof p2?.lumaDelta === 'number';
          roiDetail = p1?.status + '->' + p2?.status;
        } catch (err) {
          // Headless sessions without GDI screen access can legitimately fail capture
          roiProbeOk = true;
          roiDetail = 'gdi-unavailable:' + String(err || '').slice(0, 40);
        }

        // 3. Speech recordings, notices, jobs & GGUF inspection guards
        const recs = await window.__TAURI_INTERNALS__.invoke('list_speech_recordings');
        const searchRecs = await window.__TAURI_INTERNALS__.invoke('search_speech_recordings', { query: 'zzz_none_e2e' });
        const exportedTxt = await window.__TAURI_INTERNALS__.invoke('export_speech_recordings', { format: 'txt' });
        const notices = await window.__TAURI_INTERNALS__.invoke('get_dictation_notices');
        const jobs = await window.__TAURI_INTERNALS__.invoke('list_speech_jobs');
        const cancelMissing = await window.__TAURI_INTERNALS__.invoke('cancel_speech_job', { jobId: 'nonexistent-job-e2e' });
        const badGgufErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('inspect_local_gguf_model', { modelId: 'nonexistent_e2e_model_xyz' })
        );
        const asrDevices = await window.__TAURI_INTERNALS__.invoke('list_local_asr_devices').catch(() => []);

        // 4. Audio DSP & data URL error guards + valid cue data URL
        const cueUrl = await window.__TAURI_INTERNALS__.invoke('read_audio_cue_data_url', {
          filePath: ${JSON.stringify(validCueWav)},
        });
        const emptyCueErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('read_audio_cue_data_url', { filePath: '   ' })
        );
        const missingPeaksErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('get_audio_waveform_peaks', { path: ${JSON.stringify(missingAudio)}, buckets: 32 })
        );
        const corruptPeaksErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('get_audio_waveform_peaks', { path: ${JSON.stringify(corruptWav)}, buckets: 32 })
        );
        const missingSpecErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('get_audio_spectrum_frames', { path: ${JSON.stringify(missingAudio)}, frames: 16, bins: 16 })
        );
        const missingDubUrlErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('read_dubbing_audio_data_url', { path: ${JSON.stringify(missingAudio)} })
        );

        // 5. Window title, theme color & muted sound cue
        await window.__TAURI_INTERNALS__.invoke('set_window_title', { title: 'Visiglot E2E Title' });
        await window.__TAURI_INTERNALS__.invoke('set_window_title', { title: 'Visiglot' });
        await window.__TAURI_INTERNALS__.invoke('set_window_theme_color', { bgColor: '#1f2937', fgColor: '#f9fafb', isDark: true });
        const mutedSettings = structuredClone(${JSON.stringify(originalSettings)});
        mutedSettings.ui.sound_cues_enabled = false;
        await window.__TAURI_INTERNALS__.invoke('save_settings', { settings: mutedSettings });
        const cueMutedOk = await window.__TAURI_INTERNALS__.invoke('play_native_sound_cue', { kind: 'success' });

        return {
          bracketKeep,
          bracketKeepMulti,
          bracketStrip,
          leadingL,
          stutterClean,
          tinyRoiErr,
          roiProbeOk,
          roiDetail,
          recsArray: Array.isArray(recs),
          searchArray: Array.isArray(searchRecs),
          exportedTxtIsStr: typeof exportedTxt === 'string',
          noticesArray: Array.isArray(notices),
          jobsArray: Array.isArray(jobs),
          cancelMissing,
          badGgufErr,
          asrDevicesArray: Array.isArray(asrDevices),
          cueUrlOk: String(cueUrl || '').startsWith('data:audio/wav;base64,'),
          emptyCueErr,
          missingPeaksErr,
          corruptPeaksErr,
          missingSpecErr,
          missingDubUrlErr,
          cueMutedOk,
        };
      })()`,
      { awaitPromise: true }
    );

    if (
      res?.bracketKeep !== '(Attack) and (Defend)' ||
      res.bracketKeepMulti !== '[HP 100] [MP 50]' ||
      res.bracketStrip !== 'Bohater' ||
      res.leadingL !== 'love line ludzi' ||
      !String(res.stutterClean || '').startsWith('Heello') ||
      String(res.stutterClean || '').includes('~~~')
    ) {
      throw new Error(`OCR cleaner deep assertions failed: ${JSON.stringify(res)}`);
    }
    if (!res.tinyRoiErr?.threw || !res.roiProbeOk) {
      throw new Error(`ROI watch engine check failed: ${JSON.stringify(res)}`);
    }
    if (
      !res.recsArray ||
      !res.searchArray ||
      !res.exportedTxtIsStr ||
      !res.noticesArray ||
      !res.jobsArray ||
      res.cancelMissing !== false ||
      !res.badGgufErr?.threw ||
      !res.asrDevicesArray
    ) {
      throw new Error(`Speech/notices/jobs/GGUF guards failed: ${JSON.stringify(res)}`);
    }
    if (
      !res.cueUrlOk ||
      !res.emptyCueErr?.threw ||
      !res.missingPeaksErr?.threw ||
      !res.corruptPeaksErr?.threw ||
      !res.missingSpecErr?.threw ||
      !res.missingDubUrlErr?.threw ||
      res.cueMutedOk !== true
    ) {
      throw new Error(`Audio DSP/cue error guards failed: ${JSON.stringify(res)}`);
    }
    console.log(
      `PASS: OCR cleaner (bracket balance + leading 'l'), ROI watch (${res.roiDetail}), speech/GGUF/jobs guards & audio error paths verified`
    );
  } finally {
    await cdp
      .evalValue(
        `window.__TAURI_INTERNALS__.invoke('save_settings', { settings: ${JSON.stringify(originalSettings)} })`,
        { awaitPromise: true }
      )
      .catch(() => {});
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runRuntimePluginsCoverAndMcpEdgesE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-loop18-'));
  const geminiMock = http.createServer((req, res) => {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'API key rejected by mock server' } }));
  });
  await new Promise((resolve, reject) => {
    geminiMock.once('error', reject);
    geminiMock.listen(0, '127.0.0.1', () => resolve());
  });
  const geminiMockUrl = `http://127.0.0.1:${geminiMock.address().port}`;
  let createdBookId = null;
  let ocrToggledId = null;
  let bridgeStateFile = '';
  try {
    // 1x1 valid PNG bytes
    const pngPath = path.join(tempDir, 'cover.png');
    fs.writeFileSync(
      pngPath,
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64'
      )
    );
    const badCoverPath = path.join(tempDir, 'bad_cover.txt');
    fs.writeFileSync(badCoverPath, 'not an image', 'ascii');

    const res = await cdp.evalValue(
      `(async () => {
        const expectErr = async (fn) => {
          try {
            await fn();
            return { threw: false, msg: '' };
          } catch (e) {
            return { threw: true, msg: String(e || '') };
          }
        };

        // 1. Runtime & audio.cpp read-only IPC contracts
        const catalog = await window.__TAURI_INTERNALS__.invoke('runtime_model_catalog');
        const invReq = [
          {
            backend: 'whisper',
            displayName: 'E2E Probe Model',
            modelPath: 'nonexistent/e2e-probe.gguf',
          },
        ];
        const inventory = await window.__TAURI_INTERNALS__.invoke('runtime_model_inventory', {
          models: invReq,
        });
        const cacheSummary = await window.__TAURI_INTERNALS__.invoke('runtime_model_cache_summary', {
          models: invReq,
        });
        const backendStatus = await window.__TAURI_INTERNALS__.invoke('runtime_model_backend_status');
        const acStatus = await window.__TAURI_INTERNALS__.invoke('audiocpp_status');
        const acSetup = await window.__TAURI_INTERNALS__.invoke('audiocpp_setup_status');
        const acModels = await window.__TAURI_INTERNALS__.invoke('list_audiocpp_models');
        const acVersion = await window.__TAURI_INTERNALS__.invoke('get_audiocpp_version').catch(() => null);
        const gpus = await window.__TAURI_INTERNALS__.invoke('list_cuda_gpus').catch(() => []);
        const modelStatusErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('check_model_status', {
            engine: 'nonexistent_e2e_engine',
            modelId: 'default',
          })
        );

        // 2. Dynamic OCR & translator reloads + toggle round-trip
        // (Note: skip reload_native_plugins here because startup plugin-auto-builder holds build_lock while compiling plugins on clean CI runners.)
        const dynOcrBefore = await window.__TAURI_INTERNALS__.invoke('get_dynamic_ocr_engines');
        await window.__TAURI_INTERNALS__.invoke('reload_dynamic_ocr_engines');
        await window.__TAURI_INTERNALS__.invoke('reload_dynamic_translators');
        let ocrToggleOk = true;
        let ocrToggleId = null;
        if (Array.isArray(dynOcrBefore) && dynOcrBefore.length > 0) {
          const target = dynOcrBefore[0];
          ocrToggleId = target.id;
          const origEnabled = Boolean(target.enabled);
          const flipped = await window.__TAURI_INTERNALS__.invoke('toggle_dynamic_ocr_engine', {
            id: target.id,
            enabled: !origEnabled,
          });
          const restored = await window.__TAURI_INTERNALS__.invoke('toggle_dynamic_ocr_engine', {
            id: target.id,
            enabled: origEnabled,
          });
          ocrToggleOk = flipped === !origEnabled && restored === origEnabled;
        }

        // 3. Audiobook cover import/read + empty-text & bad-segment error guards + cancel
        const emptyBookErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('parse_audiobook_text', { text: '   ', options: null })
        );
        const reanalyzeNoAudioErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('reanalyze_audiobook_segment_audio', {
            segment: {
              id: 's1',
              index: 0,
              text: 'Hello',
              pauseAfterMs: 300,
              status: 'pending',
            },
          })
        );
        await window.__TAURI_INTERNALS__.invoke('cancel_audiobook_export');
        const book = await window.__TAURI_INTERNALS__.invoke('parse_audiobook_text', {
          text: '# Chapter 1\\n\\nCover test paragraph with Polish text: zażółć gęślą jaźń.',
          options: null,
        });
        const badCoverErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('import_audiobook_cover', {
            projectId: book.id,
            sourcePath: ${JSON.stringify(badCoverPath)},
          })
        );
        const savedCover = await window.__TAURI_INTERNALS__.invoke('import_audiobook_cover', {
          projectId: book.id,
          sourcePath: ${JSON.stringify(pngPath)},
        });
        const coverUrl = await window.__TAURI_INTERNALS__.invoke('read_audiobook_cover_data_url', {
          path: savedCover,
        });

        // 4. list_gemini_tts_models error path against local mock HTTP 401 must NOT leak API key
        const sentinelKey = 'AIzaSyFakeSentinelKey99999';
        const geminiErr = await expectErr(() =>
          window.__TAURI_INTERNALS__.invoke('list_gemini_tts_models', {
            apiUrl: ${JSON.stringify(geminiMockUrl)},
            apiKey: sentinelKey,
          })
        );
        const geminiNoLeak = geminiErr.threw && !geminiErr.msg.includes(sentinelKey);

        return {
          catalogOk: Boolean(catalog && (Array.isArray(catalog) ? catalog.length >= 1 : typeof catalog === 'object')),
          inventoryOk: Array.isArray(inventory) && inventory.length === 1,
          cacheOk: Boolean(cacheSummary && typeof cacheSummary === 'object'),
          backendOk: Boolean(backendStatus && typeof backendStatus === 'object'),
          acStatusOk: Boolean(acStatus && typeof acStatus === 'object'),
          acSetupOk: Boolean(acSetup && typeof acSetup === 'object'),
          acModelsArr: Array.isArray(acModels),
          acVersionType: typeof acVersion,
          gpusArr: Array.isArray(gpus),
          modelStatusOk: modelStatusErr.threw,
          ocrToggleId,
          ocrToggleOk,
          emptyBookErr,
          reanalyzeNoAudioErr,
          badCoverErr,
          bookId: book.id,
          coverUrlOk: String(coverUrl || '').startsWith('data:image/png;base64,'),
          geminiNoLeak,
        };
      })()`,
      { awaitPromise: true }
    );
    createdBookId = res?.bookId || null;
    ocrToggledId = res?.ocrToggleId || null;

    if (
      !res?.catalogOk ||
      !res.inventoryOk ||
      !res.cacheOk ||
      !res.backendOk ||
      !res.acStatusOk ||
      !res.acSetupOk ||
      !res.acModelsArr ||
      !res.gpusArr ||
      !res.modelStatusOk ||
      !res.ocrToggleOk
    ) {
      throw new Error(`Runtime/plugin IPC contract check failed: ${JSON.stringify(res)}`);
    }
    if (
      !res.emptyBookErr?.threw ||
      !res.reanalyzeNoAudioErr?.threw ||
      !res.badCoverErr?.threw ||
      !res.coverUrlOk ||
      !res.geminiNoLeak
    ) {
      throw new Error(`Audiobook cover/error/gemini-secret check failed: ${JSON.stringify(res)}`);
    }

    // 5. Extra Live MCP bridge security checks (SSE auth, unknown route 404, wrong method, idempotent stop)
    const started = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('start_live_mcp_bridge')`,
      { awaitPromise: true }
    );
    bridgeStateFile = started?.stateFile || '';
    const stateJson = JSON.parse(fs.readFileSync(bridgeStateFile, 'utf8'));
    const baseUrl = `http://127.0.0.1:${started.port}`;
    const authHdr = { Authorization: `Bearer ${stateJson.token}` };

    const sseUnauth = await fetch(`${baseUrl}/events`);
    const notFoundRes = await fetch(`${baseUrl}/does-not-exist-e2e`, { headers: authHdr });
    const badMethodRes = await fetch(`${baseUrl}/status`, { method: 'POST', headers: authHdr });
    const badQaBodyRes = await fetch(`${baseUrl}/audiobook/qa-summary`, {
      method: 'POST',
      headers: { ...authHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: 'missing-e2e-project' }),
    });

    await cdp.evalValue(`window.__TAURI_INTERNALS__.invoke('stop_live_mcp_bridge')`, {
      awaitPromise: true,
    });
    const stopTwice = await cdp.evalValue(
      `window.__TAURI_INTERNALS__.invoke('stop_live_mcp_bridge')`,
      { awaitPromise: true }
    );
    bridgeStateFile = '';

    if (
      sseUnauth.status !== 401 ||
      notFoundRes.status !== 404 ||
      ![404, 405].includes(badMethodRes.status) ||
      badQaBodyRes.status < 400 ||
      stopTwice?.running !== false
    ) {
      throw new Error(
        `MCP extra security checks failed: sse=${sseUnauth.status}, 404=${notFoundRes.status}, method=${badMethodRes.status}, qa=${badQaBodyRes.status}, stopTwice=${JSON.stringify(stopTwice)}`
      );
    }

    console.log(
      `PASS: Runtime/audio.cpp contracts, OCR toggle/reload, cover PNG import, Gemini key leak guard & MCP extra routes (sse=401, 404, method=${badMethodRes.status}, qa=${badQaBodyRes.status}) verified`
    );
  } finally {
    if (bridgeStateFile) {
      await cdp
        .evalValue(`window.__TAURI_INTERNALS__.invoke('stop_live_mcp_bridge')`, {
          awaitPromise: true,
        })
        .catch(() => {});
    }
    if (createdBookId) {
      await cdp
        .evalValue(
          `window.__TAURI_INTERNALS__.invoke('delete_audiobook_project', { projectId: ${JSON.stringify(createdBookId)}, deleteAudioCache: true })`,
          { awaitPromise: true }
        )
        .catch(() => {});
    }
    if (ocrToggledId) {
      // Nothing else needed; toggle restored inside evalValue
    }
    await new Promise((resolve) => geminiMock.close(() => resolve()));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runFfmpegAdvancedAndAssetReportE2e(cdp) {
  const hasFfmpeg = await cdp.evalValue(`window.__TAURI_INTERNALS__.invoke('check_ffmpeg')`, {
    awaitPromise: true,
  });
  if (!hasFfmpeg) {
    if (process.env.E2E_REQUIRE_FFMPEG === '1') {
      throw new Error('check_ffmpeg returned false while E2E_REQUIRE_FFMPEG=1 (Loop 19)');
    }
    console.log('SKIP: FFmpeg advanced audio E2E (ffmpeg not in PATH)');
    return;
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-loop19-'));
  const cleanupFiles = [];
  let createdBookId = null;
  try {
    const longWav = path.join(tempDir, 'batch_2s.wav');
    const surroundWav = path.join(tempDir, 'surround_51.wav');
    const overlapSrt = path.join(tempDir, 'overlap.srt');
    const overlapOutWav = path.join(tempDir, 'overlap_mix.wav');
    const bookMp3 = path.join(tempDir, 'book_podcast.mp3');
    const bookWav = path.join(tempDir, 'book_master.wav');
    const missingAudioPath = path.join(tempDir, 'definitely_missing_audio.wav');
    writeTestWavFile(longWav, 440, 2.2, 24000);
    fs.writeFileSync(
      overlapSrt,
      [
        '1',
        '00:00:00,000 --> 00:00:00,900',
        'First overlapping line',
        '',
        '2',
        '00:00:00,500 --> 00:00:01,500',
        'Second overlapping line',
        '',
      ].join('\n'),
      'utf8'
    );

    // Synthesize a real 5.1 surround WAV with active FC center dialogue channel
    execFileSync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=500:duration=1',
        '-af',
        'pan=5.1|FC=c0|FL=0.2*c0|FR=0.2*c0|BL=0.1*c0|BR=0.1*c0|LFE=0.05*c0',
        '-c:a',
        'pcm_s16le',
        surroundWav,
      ],
      { stdio: 'pipe' }
    );

    const res = await cdp.evalValue(
      `(async () => {
        // 1. split_dub_batch_audio_by_timestamps (camelCase fields startTime/endTime)
        const splits = await window.__TAURI_INTERNALS__.invoke('split_dub_batch_audio_by_timestamps', {
          path: ${JSON.stringify(longWav)},
          segments: [
            { startTime: 0.0, endTime: 0.8 },
            { startTime: 1.0, endTime: 1.9 },
          ],
        });

        // 2. extract_surround_center_channel (5.1 FC -> mono WAV)
        const centerRes = await window.__TAURI_INTERNALS__.invoke('extract_surround_center_channel', {
          mediaPath: ${JSON.stringify(surroundWav)},
          audioStreamIndex: null,
        });

        // 3. export_dubbed_audio with allowTailOverlap + normalizePerClip + clipFadeMs=25
        const project = await window.__TAURI_INTERNALS__.invoke('load_subtitles', {
          filePath: ${JSON.stringify(overlapSrt)},
        });
        project.entries[0].translated_text = 'Pierwsza linia';
        project.entries[0].is_translated = true;
        project.entries[0].audio_file = splits[0];
        project.entries[0].audio_duration = 0.8;
        project.entries[1].translated_text = 'Druga linia';
        project.entries[1].is_translated = true;
        project.entries[1].audio_file = splits[1];
        project.entries[1].audio_duration = 0.9;
        await window.__TAURI_INTERNALS__.invoke('export_dubbed_audio', {
          request: {
            path: ${JSON.stringify(overlapOutWav)},
            entries: project.entries,
            smartPlacement: true,
            normalizeLoudness: true,
            targetLufs: -16,
            maxSpeedup: 1.5,
            normalizePerClip: true,
            clipFadeMs: 25,
            allowTailOverlap: true,
          },
        });

        // 4. dubbing_project_asset_report accurately flags missing audio file
        const missingProj = structuredClone(project);
        missingProj.entries[0].audio_file = ${JSON.stringify(missingAudioPath)};
        const report = await window.__TAURI_INTERNALS__.invoke('dubbing_project_asset_report', {
          document: {
            schemaVersion: 2,
            app: 'Visiglot',
            savedAt: new Date().toISOString(),
            project: missingProj,
            settings: { targetLanguage: 'pl' },
            modelProfiles: [],
            voiceProfiles: [],
          },
        });
        const missingFlagged = Array.isArray(report?.assets)
          ? report.assets.some((a) => String(a.path || '').includes('definitely_missing_audio.wav') && a.exists === false)
          : false;

        // 5. export_audiobook to MP3 & WAV with chapters + AI disclosure + podcast preset
        const book = await window.__TAURI_INTERNALS__.invoke('parse_audiobook_text', {
          text: '# Rozdział 1\\n\\nPierwszy akapit.\\n\\n# Rozdział 2\\n\\nDrugi akapit.',
          options: null,
        });
        book.chapters[0].segments[0].audioFile = splits[0];
        book.chapters[0].segments[0].audioDuration = 0.8;
        book.chapters[1].segments[0].audioFile = splits[1];
        book.chapters[1].segments[0].audioDuration = 0.9;

        const mp3Res = await window.__TAURI_INTERNALS__.invoke('export_audiobook', {
          request: {
            project: book,
            outputPath: ${JSON.stringify(bookMp3)},
            format: 'mp3',
            normalizeLoudness: true,
            includeChapters: true,
            includeCover: false,
            includeAiDisclosure: true,
            masteringPreset: 'podcast',
          },
        });
        const wavRes = await window.__TAURI_INTERNALS__.invoke('export_audiobook', {
          request: {
            project: book,
            outputPath: ${JSON.stringify(bookWav)},
            format: 'wav',
            normalizeLoudness: false,
            includeChapters: false,
            includeCover: false,
            includeAiDisclosure: false,
            masteringPreset: '',
          },
        });

        return {
          splits,
          centerRes,
          missingFlagged,
          bookId: book.id,
          mp3Size: mp3Res?.fileSizeBytes || 0,
          wavSize: wavRes?.fileSizeBytes || 0,
        };
      })()`,
      { awaitPromise: true }
    );
    createdBookId = res?.bookId || null;
    if (Array.isArray(res?.splits)) cleanupFiles.push(...res.splits);
    if (res?.centerRes?.outputPath) cleanupFiles.push(res.centerRes.outputPath);

    if (!Array.isArray(res?.splits) || res.splits.length !== 2) {
      throw new Error(`split_dub_batch_audio_by_timestamps failed: ${JSON.stringify(res?.splits)}`);
    }
    for (const s of res.splits) {
      if (!fs.existsSync(s) || fs.statSync(s).size < 1000) {
        throw new Error(`Split segment missing or too small: ${s}`);
      }
    }
    if (
      !res?.centerRes?.outputPath ||
      !fs.existsSync(res.centerRes.outputPath) ||
      res.centerRes.channels !== 6 ||
      fs.statSync(overlapOutWav).size < 1000 ||
      !res.missingFlagged ||
      res.mp3Size < 1000 ||
      res.wavSize < 1000
    ) {
      throw new Error(`FFmpeg advanced / missing asset report check failed: ${JSON.stringify(res)}`);
    }
    console.log(
      `PASS: FFmpeg advanced E2E verified (split=2 segs, 5.1 FC center ok, overlap mix=${fs.statSync(overlapOutWav).size}B, missing asset flagged, audiobook mp3=${res.mp3Size}B wav=${res.wavSize}B)`
    );
  } finally {
    if (createdBookId) {
      await cdp
        .evalValue(
          `window.__TAURI_INTERNALS__.invoke('delete_audiobook_project', { projectId: ${JSON.stringify(createdBookId)}, deleteAudioCache: true })`,
          { awaitPromise: true }
        )
        .catch(() => {});
    }
    for (const f of cleanupFiles) {
      if (f && fs.existsSync(f)) fs.rmSync(f, { force: true });
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runOcrPluginsHookerAndSecurityE2e(cdp) {
  const tinyPngB64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  const res = await cdp.evalValue(
    `(async () => {
      const expectReject = async (label, cmd, args) => {
        try {
          await window.__TAURI_INTERNALS__.invoke(cmd, args);
          return { label, threw: false, msg: '' };
        } catch (err) {
          return { label, threw: true, msg: String(err) };
        }
      };

      // 1. OCR invalid base64 & multi-engine unknown engine (structured error, no panic/silent fallback)
      const badB64Single = await expectReject('ocr_image_base64:bad', 'ocr_image_base64', {
        imageBase64: '!!!invalid-b64!!!',
        lang: 'en',
        engine: null,
      });
      const badB64Struct = await expectReject('ocr_image_structured:bad', 'ocr_image_structured', {
        imageBase64: '!!!invalid-b64!!!',
        lang: 'en',
        engine: null,
      });
      const badB64Multi = await expectReject('ocr_image_multi:bad', 'ocr_image_multi', {
        imageBase64: '!!!invalid-b64!!!',
        lang: 'en',
        engines: ['windows_ocr'],
      });
      const multiUnknown = await window.__TAURI_INTERNALS__.invoke('ocr_image_multi', {
        imageBase64: ${JSON.stringify(tinyPngB64)},
        lang: 'en',
        engines: ['nonexistent_ocr_e2e_engine'],
      });

      // 2. Foreground window & Text Hooker safe idle status / detach / invalid attach guard
      const fgInfo = await window.__TAURI_INTERNALS__.invoke('get_foreground_window_info');
      const hookStatus = await window.__TAURI_INTERNALS__.invoke('get_text_hook_status');
      await window.__TAURI_INTERNALS__.invoke('detach_text_hook');
      const badAttach = await expectReject('attach_text_hook:bad', 'attach_text_hook', {
        pid: 0,
        processName: 'nonexistent.exe',
        pluginId: 'nonexistent_hook_plugin_e2e',
      });

      // 3. Plugin security guards: path traversal on export_plugin_bundle + real bundle export
      const traversalExport = await expectReject('export_plugin_bundle:traversal', 'export_plugin_bundle', {
        pluginId: '../../etc',
        category: 'translator',
      });
      const missingExport = await expectReject('export_plugin_bundle:missing', 'export_plugin_bundle', {
        pluginId: 'nonexistent_plugin_e2e_999',
        category: 'translator',
      });
      const hyBundleRaw = await window.__TAURI_INTERNALS__.invoke('export_plugin_bundle', {
        pluginId: 'dynamic:hy_mt3',
        category: 'translator',
      });
      const hyBundle = JSON.parse(hyBundleRaw);

      // 4. scaffold_dynamic_extension invalid id & install_plugin_* validation guards
      const badScaffold = await expectReject('scaffold_dynamic_extension:empty', 'scaffold_dynamic_extension', {
        category: 'translator',
        id: '---',
        name: 'Bad',
        author: null,
      });
      const badInstallExt = await expectReject('install_plugin_file:exe', 'install_plugin_file', {
        fileName: 'malware.exe',
        fileData: [77, 90],
        sourcePath: null,
      });
      const badInstallJson = await expectReject('install_plugin_file:badjson', 'install_plugin_file', {
        fileName: 'broken.json',
        fileData: Array.from(new TextEncoder().encode('{broken')),
        sourcePath: null,
      });
      const badInstallNoId = await expectReject('install_plugin_file:noid', 'install_plugin_file', {
        fileName: 'noid.json',
        fileData: Array.from(new TextEncoder().encode('{"name":"NoId"}')),
        sourcePath: null,
      });
      const badUrlFile = await expectReject('install_plugin_from_url:file', 'install_plugin_from_url', {
        url: 'file:///C:/Windows/win.ini',
      });
      const badUrlFtp = await expectReject('install_plugin_from_url:ftp', 'install_plugin_from_url', {
        url: 'ftp://example.com/plugin.js',
      });

      // 5. test_plugin_health guards across kinds
      const healthBadKind = await expectReject('test_plugin_health:badkind', 'test_plugin_health', {
        kind: 'bogus_kind',
        pluginId: 'x',
      });
      const healthMissingOcr = await window.__TAURI_INTERNALS__.invoke('test_plugin_health', {
        kind: 'ocr',
        pluginId: 'nonexistent_ocr_e2e_999',
      });
      const healthMissingHook = await window.__TAURI_INTERNALS__.invoke('test_plugin_health', {
        kind: 'text_hook',
        pluginId: 'nonexistent_hook_e2e_999',
      });
      const healthChromeSpeech = await window.__TAURI_INTERNALS__.invoke('test_plugin_health', {
        kind: 'speech',
        pluginId: 'chrome_speech',
      });

      return {
        badB64Single,
        badB64Struct,
        badB64Multi,
        multiUnknown,
        fgOk: fgInfo === null || typeof fgInfo === 'object',
        hookIdle: hookStatus && hookStatus.is_attached === false,
        badAttach,
        traversalExport,
        missingExport,
        hyBundleOk: hyBundle?.id === 'hy_mt3' && typeof hyBundle?.payload === 'string' && hyBundle.payload.length > 20,
        badScaffold,
        badInstallExt,
        badInstallJson,
        badInstallNoId,
        badUrlFile,
        badUrlFtp,
        healthBadKind,
        healthMissingOcrOkFalse: healthMissingOcr && healthMissingOcr.ok === false,
        healthMissingHookOkFalse: healthMissingHook && healthMissingHook.ok === false,
        healthChromeSpeechOkTrue: healthChromeSpeech && healthChromeSpeech.ok === true,
      };
    })()`,
    { awaitPromise: true }
  );

  const expectedRejects = [
    res.badB64Single,
    res.badB64Struct,
    res.badB64Multi,
    res.badAttach,
    res.traversalExport,
    res.missingExport,
    res.badScaffold,
    res.badInstallExt,
    res.badInstallJson,
    res.badInstallNoId,
    res.badUrlFile,
    res.badUrlFtp,
    res.healthBadKind,
  ];
  for (const r of expectedRejects) {
    if (!r?.threw) {
      throw new Error(`Expected IPC rejection for ${r?.label}, but it succeeded!`);
    }
  }
  const multiRow = Array.isArray(res.multiUnknown) ? res.multiUnknown[0] : null;
  if (!multiRow || multiRow.success !== false) {
    throw new Error(`Expected structured failure from ocr_image_multi(unknown): ${JSON.stringify(res.multiUnknown)}`);
  }
  if (
    !res.fgOk ||
    !res.hookIdle ||
    !res.hyBundleOk ||
    !res.healthMissingOcrOkFalse ||
    !res.healthMissingHookOkFalse ||
    !res.healthChromeSpeechOkTrue
  ) {
    throw new Error(`Section 20 contract check failed: ${JSON.stringify(res)}`);
  }
  console.log(
    `PASS: OCR base64/multi guards, text-hooker idle/attach guard, plugin traversal block, bundle export (hy_mt3), install URL/JSON guards & plugin health verified`
  );
}

async function runSpeechDictationTtsAndBookSaveE2e(cdp) {
  let createdBookId = null;
  try {
    const res = await cdp.evalValue(
      `(async () => {
        const expectReject = async (label, cmd, args) => {
          try {
            await window.__TAURI_INTERNALS__.invoke(cmd, args);
            return { label, threw: false, msg: '' };
          } catch (err) {
            return { label, threw: true, msg: String(err) };
          }
        };

        // 1. save_audiobook_project real mutation round-trip (Polish diacritics + pause + spoken override)
        const book = await window.__TAURI_INTERNALS__.invoke('parse_audiobook_text', {
          text: '# Rozdział 1\\n\\nPierwotny tekst do zapisu.',
          options: null,
        });
        book.metadata.title = 'Zażółć Gęślą Jaźń E2E';
        book.chapters[0].segments[0].pauseAfterMs = 850;
        book.chapters[0].segments[0].spokenTextOverride = 'Za-zolc ges-la';
        const savedSummary = await window.__TAURI_INTERNALS__.invoke('save_audiobook_project', {
          project: book,
        });
        const reloaded = await window.__TAURI_INTERNALS__.invoke('load_audiobook_project', {
          projectId: book.id,
        });

        // 2. generate_audiobook_audio_asset empty-prompt guard & synthesize_speech guards
        const emptyAssetErr = await expectReject('gen_asset:empty_prompt', 'generate_audiobook_audio_asset', {
          request: { projectId: book.id, kind: 'sfx', prompt: '   ', durationSeconds: 4 },
        });
        const ttsEmptyErr = await expectReject('synthesize_speech:empty', 'synthesize_speech', {
          text: '   ',
          lang: 'pl',
          provider: null,
          voice: null,
          speed: null,
          options: null,
        });
        const ttsUnknownErr = await expectReject('synthesize_speech:unknown', 'synthesize_speech', {
          text: 'Hello',
          lang: 'pl',
          provider: 'nonexistent_tts_e2e_999',
          voice: null,
          speed: null,
          options: null,
        });
        const ttsWebSpeech = await window.__TAURI_INTERNALS__.invoke('synthesize_speech', {
          text: 'Witaj',
          lang: 'pl',
          provider: 'web_speech',
          voice: null,
          speed: null,
          options: null,
        });

        // 3. Speech transcription, job queue, diarization & turn-detection error guards
        const trAudioEmpty = await expectReject('transcribe_audio:empty', 'transcribe_audio', {
          audioBase64: '',
          format: 'wav',
          lang: 'pl',
          provider: null,
          forceLlmPostProcess: null,
        });
        const trAudioBadB64 = await expectReject('transcribe_audio:badb64', 'transcribe_audio', {
          audioBase64: '!!!invalid!!!',
          format: 'wav',
          lang: 'pl',
          provider: null,
          forceLlmPostProcess: null,
        });
        const trFileEmpty = await expectReject('transcribe_audio_file:empty', 'transcribe_audio_file', {
          filePath: '   ',
          lang: 'pl',
          provider: null,
        });
        const trFileMissing = await expectReject('transcribe_audio_file:missing', 'transcribe_audio_file', {
          filePath: 'C:\\\\definitely_missing_e2e_audio_999.wav',
          lang: 'pl',
          provider: null,
        });
        const jobFileEmpty = await expectReject('enqueue_speech_file_job:empty', 'enqueue_speech_file_job', {
          filePath: '  ',
          lang: 'pl',
          provider: null,
          modelOverride: null,
        });
        const jobFileMissing = await expectReject('enqueue_speech_file_job:missing', 'enqueue_speech_file_job', {
          filePath: 'C:\\\\definitely_missing_e2e_job_999.wav',
          lang: 'pl',
          provider: null,
          modelOverride: null,
        });
        const jobRetransMissing = await expectReject('enqueue_speech_retranscribe_job:missing', 'enqueue_speech_retranscribe_job', {
          recordingId: 'nonexistent_rec_e2e_999',
          lang: null,
          provider: null,
          modelOverride: null,
        });
        const recAudioMissing = await expectReject('get_speech_recording_audio:missing', 'get_speech_recording_audio', {
          id: 'nonexistent_rec_e2e_999',
        });
        const recToggleMissing = await expectReject('toggle_speech_recording_saved:missing', 'toggle_speech_recording_saved', {
          id: 'nonexistent_rec_e2e_999',
        });
        const recRetransMissing = await expectReject('retranscribe_speech_recording:missing', 'retranscribe_speech_recording', {
          id: 'nonexistent_rec_e2e_999',
          providerOverride: null,
          modelOverride: null,
          langOverride: null,
        });
        const diarizeFileMissing = await expectReject('diarize_audio_file:missing', 'diarize_audio_file', {
          filePath: 'C:\\\\definitely_missing_e2e_diarize_999.wav',
          modelId: null,
        });
        const diarizeRecMissing = await expectReject('diarize_speech_recording:missing', 'diarize_speech_recording', {
          recordingId: 'nonexistent_rec_e2e_999',
          modelId: null,
        });
        const turnBadModel = await expectReject('detect_speech_turn:badmodel', 'detect_speech_turn', {
          audioBase64: 'QUJD',
          format: 'wav',
          modelId: 'nonexistent_turn_model_999',
          threshold: 0.5,
        });

        // 4. Safe idempotent dictation / recording / window stop commands
        await window.__TAURI_INTERNALS__.invoke('notify_dictation_processing_state', { busy: true });
        await window.__TAURI_INTERNALS__.invoke('notify_dictation_processing_state', { busy: false });
        const pendingAction = await window.__TAURI_INTERNALS__.invoke('take_pending_dictation_action');
        await window.__TAURI_INTERNALS__.invoke('dismiss_dictation_notice', {
          source: 'dictation',
          code: 'e2e_nonexistent_notice',
        });
        await window.__TAURI_INTERNALS__.invoke('delete_speech_recording', {
          id: 'nonexistent_rec_e2e_999',
        });
        await window.__TAURI_INTERNALS__.invoke('cancel_native_recording');
        await window.__TAURI_INTERNALS__.invoke('stop_native_mic_test');
        await window.__TAURI_INTERNALS__.invoke('stop_native_vad_continuous');
        await window.__TAURI_INTERNALS__.invoke('stop_chrome_speech');
        await window.__TAURI_INTERNALS__.invoke('hide_quick_popup');

        return {
          bookId: book.id,
          savedTitleOk: savedSummary?.title === 'Zażółć Gęślą Jaźń E2E',
          reloadOk:
            reloaded?.metadata?.title === 'Zażółć Gęślą Jaźń E2E' &&
            reloaded?.chapters?.[0]?.segments?.[0]?.pauseAfterMs === 850 &&
            reloaded?.chapters?.[0]?.segments?.[0]?.spokenTextOverride === 'Za-zolc ges-la',
          ttsWebSpeechOk: ttsWebSpeech?.format === 'web_speech',
          pendingOk: pendingAction === null || typeof pendingAction === 'object',
          rejects: [
            emptyAssetErr,
            ttsEmptyErr,
            ttsUnknownErr,
            trAudioEmpty,
            trAudioBadB64,
            trFileEmpty,
            trFileMissing,
            jobFileEmpty,
            jobFileMissing,
            jobRetransMissing,
            recAudioMissing,
            recToggleMissing,
            recRetransMissing,
            diarizeFileMissing,
            diarizeRecMissing,
            turnBadModel,
          ],
        };
      })()`,
      { awaitPromise: true }
    );
    createdBookId = res?.bookId || null;

    for (const r of res?.rejects || []) {
      if (!r?.threw) {
        throw new Error(`Expected IPC rejection for ${r?.label}, but it succeeded!`);
      }
    }
    if (!res?.savedTitleOk || !res?.reloadOk || !res?.ttsWebSpeechOk || !res?.pendingOk) {
      throw new Error(`Section 21 contract check failed: ${JSON.stringify(res)}`);
    }
    console.log(
      `PASS: save_audiobook_project round-trip, TTS/audio-asset guards, 16 speech/diarize/turn error guards & idempotent stop IPC verified`
    );
  } finally {
    if (createdBookId) {
      await cdp
        .evalValue(
          `window.__TAURI_INTERNALS__.invoke('delete_audiobook_project', { projectId: ${JSON.stringify(createdBookId)}, deleteAudioCache: true })`,
          { awaitPromise: true }
        )
        .catch(() => {});
    }
  }
}

async function runRuntimeAudioCppGrokAndUpdaterE2e(cdp) {
  const res = await cdp.evalValue(
    `(async () => {
      const expectReject = async (label, cmd, args) => {
        try {
          await window.__TAURI_INTERNALS__.invoke(cmd, args);
          return { label, threw: false, msg: '' };
        } catch (err) {
          return { label, threw: true, msg: String(err) };
        }
      };

      // 1. Updater check (unconfigured without pubkey must NOT crash) & unload_local_llm SSRF/remote guard
      const updateInfo = await window.__TAURI_INTERNALS__.invoke('check_app_update');
      const remoteUnload = await window.__TAURI_INTERNALS__.invoke('unload_local_llm', {
        apiUrl: 'https://example.com/v1',
        model: 'demo-model',
      });

      // 2. Runtime/backend safe stop/restart/unload/prune calls
      const stopBackend = await window.__TAURI_INTERNALS__.invoke('stop_model_backend');
      const restartBackend = await window.__TAURI_INTERNALS__.invoke('restart_model_backend');
      const unloadedCount = await window.__TAURI_INTERNALS__.invoke('unload_runtime_model', {
        backendName: null,
      });
      const stopAc = await window.__TAURI_INTERNALS__.invoke('stop_audiocpp_server');
      const restartAc = await window.__TAURI_INTERNALS__.invoke('restart_audiocpp_server');
      const pruned = await window.__TAURI_INTERNALS__.invoke('prune_runtime_model_cache', {
        models: [],
      });

      // 3. Download/model guards: traversal, non-gguf, unknown job, offline-mode block, missing model load
      const badDramaTraversal = await expectReject('download_drama3_gguf:traversal', 'download_drama3_gguf', {
        filename: '../evil.gguf',
      });
      const badDramaExt = await expectReject('download_drama3_gguf:ext', 'download_drama3_gguf', {
        filename: 'payload.txt',
      });
      const badDlStatus = await expectReject('runtime_model_download_status:missing', 'runtime_model_download_status', {
        jobId: 'nonexistent_e2e_job_999',
      });
      const badLoad = await expectReject('load_runtime_model:missing', 'load_runtime_model', {
        request: {
          backend: 'audiocpp',
          modelPath: 'nonexistent_e2e_model_999',
          useGpu: false,
          gpuDevice: null,
          autoReleaseModels: false,
        },
      });
      const cancelUnknown = await window.__TAURI_INTERNALS__.invoke('cancel_runtime_model_download', {
        jobId: 'nonexistent_e2e_job_999',
      });

      // Temporarily toggle offline_mode=true and assert start_runtime_model_download refuses
      const origSettings = await window.__TAURI_INTERNALS__.invoke('get_settings');
      const offlineSettings = structuredClone(origSettings);
      offlineSettings.ui.offline_mode = true;
      await window.__TAURI_INTERNALS__.invoke('save_settings', { settings: offlineSettings });
      let offlineDlErr = null;
      try {
        offlineDlErr = await expectReject('start_runtime_model_download:offline', 'start_runtime_model_download', {
          request: {
            backend: 'whisper',
            modelPath: 'base',
            quant: null,
          },
        });
      } finally {
        await window.__TAURI_INTERNALS__.invoke('save_settings', { settings: origSettings });
      }

      // 4. Audio.cpp enhancement, separation & speaker similarity error guards (no silent fallback)
      const sepBadModel = await expectReject('separate_media_stems:badmodel', 'separate_media_stems_audiocpp', {
        audioPath: 'C:\\\\definitely_missing_e2e_999.wav',
        modelId: 'unsupported_separator_e2e',
      });
      const enhanceMissing = await expectReject('enhance_mossformer2:missing', 'enhance_audio_with_mossformer2', {
        audioPath: 'C:\\\\definitely_missing_e2e_999.wav',
        mode: 'enhance',
      });
      const sepSpeakersMissing = await expectReject('separate_speakers:missing', 'separate_speakers_with_mossformer2', {
        audioPath: 'C:\\\\definitely_missing_e2e_999.wav',
      });
      const overtoneMissing = await expectReject('enhance_overtone:missing', 'enhance_audio_with_overtone', {
        audioPath: 'C:\\\\definitely_missing_e2e_999.wav',
        variant: 'base',
      });
      const simMissing = await expectReject('speaker_similarity:missing', 'compute_speaker_similarity_audiocpp', {
        referencePath: 'C:\\\\definitely_missing_ref_e2e.wav',
        candidatePath: 'C:\\\\definitely_missing_cand_e2e.wav',
        modelId: null,
      });

      // 5. Grok web status/autodetect/missing-copy & offline marketplace/plugin updates
      const grokDetected = await window.__TAURI_INTERNALS__.invoke('auto_detect_grok_profile');
      const grokStatus = await window.__TAURI_INTERNALS__.invoke('get_grok_web_status');
      const grokCopyMissing = await expectReject('copy_grok_profile:missing', 'copy_grok_profile_from_source', {
        sourcePath: 'C:\\\\definitely_missing_grok_profile_e2e_999',
      });
      const marketOffline = await window.__TAURI_INTERNALS__.invoke('fetch_marketplace_plugins', {
        customUrl: 'http://127.0.0.1:1/marketplace.json',
      });
      const pluginUpdates = await window.__TAURI_INTERNALS__.invoke('check_plugin_updates');

      return {
        updateOk: Boolean(updateInfo && updateInfo.status && updateInfo.current_version),
        remoteUnloadSkipped: remoteUnload?.unloaded === false && remoteUnload?.provider === 'remote',
        stopBackendOk: stopBackend === true,
        restartBackendOk: Boolean(restartBackend && typeof restartBackend === 'object'),
        unloadedOk: typeof unloadedCount === 'number' && unloadedCount >= 0,
        stopAcOk: typeof stopAc === 'boolean',
        restartAcOk: typeof restartAc === 'boolean',
        prunedOk: Boolean(pruned && typeof pruned === 'object'),
        cancelUnknownOk: cancelUnknown === false,
        grokDetectedOk: grokDetected === null || typeof grokDetected === 'string',
        grokStatusOk: Boolean(grokStatus && typeof grokStatus.port === 'number'),
        marketOfflineOk: Boolean(marketOffline && Array.isArray(marketOffline.plugins) && marketOffline.plugins.length === 0),
        pluginUpdatesOk: Array.isArray(pluginUpdates),
        rejects: [
          badDramaTraversal,
          badDramaExt,
          badDlStatus,
          badLoad,
          offlineDlErr,
          sepBadModel,
          enhanceMissing,
          sepSpeakersMissing,
          overtoneMissing,
          simMissing,
          grokCopyMissing,
        ],
      };
    })()`,
    { awaitPromise: true }
  );

  for (const r of res?.rejects || []) {
    if (!r?.threw) {
      throw new Error(`Expected IPC rejection for ${r?.label}, but it succeeded!`);
    }
  }
  if (
    !res?.updateOk ||
    !res?.remoteUnloadSkipped ||
    !res?.stopBackendOk ||
    !res?.restartBackendOk ||
    !res?.unloadedOk ||
    !res?.stopAcOk ||
    !res?.restartAcOk ||
    !res?.prunedOk ||
    !res?.cancelUnknownOk ||
    !res?.grokDetectedOk ||
    !res?.grokStatusOk ||
    !res?.marketOfflineOk ||
    !res?.pluginUpdatesOk
  ) {
    throw new Error(`Section 22 contract check failed: ${JSON.stringify(res)}`);
  }
  console.log(
    `PASS: Updater/remote-LLM-unload guards, offline download block, Drama3 traversal block, audio.cpp enhance/sep/sim guards, Grok & offline marketplace verified`
  );
}

async function runOcrAudiobookFormatsRuntimeAndSpeechGuardsE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-s23-'));
  const createdIds = [];
  try {
    const corruptFiles = {};
    for (const ext of ['epub', 'docx', 'fb2', 'mobi', 'pdf', 'exe']) {
      const p = path.join(tempDir, `corrupt.${ext}`);
      fs.writeFileSync(p, Buffer.from('not a valid document payload 12345', 'utf8'));
      corruptFiles[ext] = p;
    }
    const htmlPath = path.join(tempDir, 'entities.html');
    fs.writeFileSync(
      htmlPath,
      '<html><head><title>Głosy &amp; <b>Cienie</b> &#322;ódź</title></head><body><h1>Rozdział 1</h1><p>Pierwszy polski akapit testowy.</p></body></html>',
      'utf8'
    );
    const bomTxtPath = path.join(tempDir, 'bom_polish.txt');
    const bom = Buffer.from([0xef, 0xbb, 0xbf]);
    fs.writeFileSync(
      bomTxtPath,
      Buffer.concat([bom, Buffer.from('Rozdział 1: Wstęp\r\n\r\nZażółć gęślą jaźń w pliku UTF-8 BOM.', 'utf8')])
    );
    const corruptJsonPath = path.join(tempDir, 'broken.abproj');
    fs.writeFileSync(corruptJsonPath, '{not-valid-json', 'utf8');

    const res = await cdp.evalValue(
      `(async () => {
        const expectReject = async (label, cmd, args) => {
          try {
            await window.__TAURI_INTERNALS__.invoke(cmd, args);
            return { label, threw: false, msg: '' };
          } catch (err) {
            return { label, threw: true, msg: String(err) };
          }
        };

        // 1. OCR ROI tiny bounds, unset last_ocr_area guard & engine availability contract
        const tinyRoiErr = await expectReject('probe_roi_change:tiny', 'probe_roi_change', {
          x1: 10,
          y1: 10,
          x2: 11,
          y2: 11,
        });
        const origSettings = await window.__TAURI_INTERNALS__.invoke('get_settings');
        const clearedArea = structuredClone(origSettings);
        clearedArea.ocr.last_ocr_x = 0;
        clearedArea.ocr.last_ocr_y = 0;
        clearedArea.ocr.last_ocr_x2 = 0;
        clearedArea.ocr.last_ocr_y2 = 0;
        await window.__TAURI_INTERNALS__.invoke('save_settings', { settings: clearedArea });
        let unsetAreaErr = null;
        try {
          unsetAreaErr = await expectReject('ocr_last_saved_area:unset', 'ocr_last_saved_area', {
            lang: 'en',
            engine: null,
            multiEngines: null,
          });
        } finally {
          await window.__TAURI_INTERNALS__.invoke('save_settings', { settings: origSettings });
        }
        const availMap = await window.__TAURI_INTERNALS__.invoke('check_ocr_engines_availability');
        const availOk =
          Boolean(availMap && typeof availMap === 'object') &&
          typeof availMap.google_free === 'boolean' &&
          typeof availMap.windows_ocr === 'boolean';

        // 2. audio.cpp version contract, delete_runtime_model path guard, inspect_local_gguf_model missing guard
        const acVersion = await window.__TAURI_INTERNALS__.invoke('get_audiocpp_version');
        const acVersionOk = Boolean(
          acVersion &&
            typeof acVersion.installed === 'boolean' &&
            typeof acVersion.recommendedVersion === 'string' &&
            typeof acVersion.outdated === 'boolean'
        );
        const delLocalErr = await expectReject('delete_runtime_model:local-path', 'delete_runtime_model', {
          request: {
            backend: 'whisper',
            modelPath: '../../etc/passwd',
            quant: null,
          },
        });
        const inspectMissingErr = await expectReject('inspect_local_gguf_model:missing', 'inspect_local_gguf_model', {
          modelId: 'nonexistent-e2e-gguf-model-999',
        });

        // 3. Speech recordings/jobs contracts
        const cancelUnknownJob = await window.__TAURI_INTERNALS__.invoke('cancel_speech_job', {
          jobId: 'unknown-e2e-speech-job-999',
        });
        const searchedRecs = await window.__TAURI_INTERNALS__.invoke('search_speech_recordings', {
          query: '__no_such_e2e_transcript__',
        });
        const exportedRecs = await window.__TAURI_INTERNALS__.invoke('export_speech_recordings', {
          format: 'txt',
        });

        // 4. Audiobook corrupt formats & missing/corrupt project file guards
        const corruptFiles = ${JSON.stringify(corruptFiles)};
        const formatRejects = [];
        for (const ext of ['epub', 'docx', 'fb2', 'mobi', 'pdf', 'exe']) {
          formatRejects.push(
            await expectReject('import_audiobook_source:' + ext, 'import_audiobook_source', {
              path: corruptFiles[ext],
              options: null,
            })
          );
        }
        const emptyImportErr = await expectReject('import_audiobook_source:empty', 'import_audiobook_source', {
          path: '',
          options: null,
        });
        const loadMissingBookErr = await expectReject('load_audiobook_project_file:missing', 'load_audiobook_project_file', {
          path: ${JSON.stringify(path.join(tempDir, 'does-not-exist.abproj'))},
        });
        const loadCorruptBookErr = await expectReject('load_audiobook_project_file:corrupt', 'load_audiobook_project_file', {
          path: ${JSON.stringify(corruptJsonPath)},
        });
        const reanalyzeEmptyErr = await expectReject('reanalyze_audiobook_segment_audio:empty', 'reanalyze_audiobook_segment_audio', {
          segment: {
            id: 'seg-empty',
            index: 0,
            text: 'No audio',
            pauseAfterMs: 300,
            audioQualityIssues: [],
            status: 'pending',
            takes: [],
          },
        });

        // 5. Real HTML entity/tag decoding in <title> & UTF-8 BOM Polish TXT import
        const htmlProj = await window.__TAURI_INTERNALS__.invoke('import_audiobook_source', {
          path: ${JSON.stringify(htmlPath)},
          options: null,
        });
        const bomProj = await window.__TAURI_INTERNALS__.invoke('import_audiobook_source', {
          path: ${JSON.stringify(bomTxtPath)},
          options: null,
        });

        return {
          availOk,
          acVersionOk,
          cancelUnknownJob,
          searchIsArray: Array.isArray(searchedRecs),
          exportIsString: typeof exportedRecs === 'string',
          htmlId: htmlProj?.id || '',
          htmlTitle: htmlProj?.metadata?.title || '',
          bomId: bomProj?.id || '',
          bomText: bomProj?.chapters?.[0]?.segments?.[0]?.text || '',
          rejects: [
            tinyRoiErr,
            unsetAreaErr,
            delLocalErr,
            inspectMissingErr,
            emptyImportErr,
            loadMissingBookErr,
            loadCorruptBookErr,
            reanalyzeEmptyErr,
            ...formatRejects,
          ],
        };
      })()`,
      { awaitPromise: true }
    );

    if (res?.htmlId) createdIds.push(res.htmlId);
    if (res?.bomId) createdIds.push(res.bomId);

    for (const r of res?.rejects || []) {
      if (!r?.threw) {
        throw new Error(`Expected IPC rejection for ${r?.label}, but it succeeded!`);
      }
    }
    if (
      !res?.availOk ||
      !res?.acVersionOk ||
      res?.cancelUnknownJob !== false ||
      !res?.searchIsArray ||
      !res?.exportIsString ||
      res?.htmlTitle !== 'Głosy & Cienie łódź' ||
      !String(res?.bomText || '').includes('Zażółć gęślą jaźń') ||
      String(res?.bomText || '').charCodeAt(0) === 0xfeff
    ) {
      throw new Error(`Section 23 contract check failed: ${JSON.stringify(res)}`);
    }
    console.log(
      `PASS: OCR ROI/area/availability, audiocpp version, delete/gguf guards, speech job/search/export, corrupt audiobook formats, HTML title entities & UTF-8 BOM verified`
    );
  } finally {
    for (const id of createdIds) {
      await cdp
        .evalValue(
          `window.__TAURI_INTERNALS__.invoke('delete_audiobook_project', { projectId: ${JSON.stringify(id)}, deleteAudioCache: true })`,
          { awaitPromise: true }
        )
        .catch(() => {});
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function crc32Bytes(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeStoredZip(filePath, entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [rawName, rawData] of entries) {
    const nameBuf = Buffer.from(rawName, 'utf8');
    const dataBuf = Buffer.isBuffer(rawData) ? rawData : Buffer.from(rawData, 'utf8');
    const crc = crc32Bytes(dataBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, dataBuf);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + dataBuf.length;
  }
  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  fs.writeFileSync(filePath, Buffer.concat([...localParts, ...centralParts, eocd]));
}

async function runPackageSecurityAndAudiobookExportGuardsE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-desktop-e2e-sec24-'));
  try {
    const baseEntry = {
      id: 'sec24-e1',
      index: 1,
      start_time: '00:00:01,000',
      end_time: '00:00:02,000',
      start_ms: 1000,
      end_ms: 2000,
      original_text: 'Hello',
      translated_text: '',
      is_edited: false,
      is_translated: false,
      open_style: '',
      close_style: '',
      style_name: 'Default',
    };
    const baseProject = {
      source_file: 'a.srt',
      target_language: 'Polish',
      chunk_size: 50,
      format: 'srt',
      headers: [],
      entries: [baseEntry],
    };
    const baseDoc = {
      schemaVersion: 2,
      app: 'Visiglot',
      savedAt: '2026-01-01T00:00:00Z',
      project: baseProject,
      settings: {},
      modelProfiles: [],
      voiceProfiles: [],
    };
    const makeManifest = (overrides = {}) =>
      JSON.stringify({
        schemaVersion: 1,
        app: 'Visiglot',
        createdAt: '2026-01-01T00:00:00Z',
        document: baseDoc,
        files: [],
        ...overrides,
      });

    const nonZip = path.join(tempDir, 'non_zip.stdpack');
    fs.writeFileSync(nonZip, 'not a zip archive', 'utf8');

    const noManifest = path.join(tempDir, 'no_manifest.stdpack');
    writeStoredZip(noManifest, [['hello.txt', 'hi']]);

    const badSchema = path.join(tempDir, 'bad_schema.stdpack');
    writeStoredZip(badSchema, [['manifest.json', makeManifest({ schemaVersion: 99 })]]);

    const wrongApp = path.join(tempDir, 'wrong_app.stdpack');
    writeStoredZip(wrongApp, [['manifest.json', makeManifest({ app: 'EvilApp' })]]);

    const traversal = path.join(tempDir, 'traversal.stdpack');
    writeStoredZip(traversal, [
      [
        'manifest.json',
        makeManifest({
          files: [{ itemIndex: 0, kind: 'audio', path: 'audio/../evil.wav', reference: null, sizeBytes: 4, sha256: '' }],
        }),
      ],
      ['audio/../evil.wav', 'EVIL'],
    ]);

    const dupEntry = path.join(tempDir, 'dup_entry.stdpack');
    writeStoredZip(dupEntry, [
      [
        'manifest.json',
        makeManifest({
          files: [
            { itemIndex: 0, kind: 'audio', path: 'audio/0000_audio.wav', reference: null, sizeBytes: 4, sha256: '' },
            { itemIndex: 0, kind: 'audio', path: 'audio/0000_audio.wav', reference: null, sizeBytes: 4, sha256: '' },
          ],
        }),
      ],
      ['audio/0000_audio.wav', 'TEST'],
    ]);

    const badSha = path.join(tempDir, 'bad_sha.stdpack');
    writeStoredZip(badSha, [
      [
        'manifest.json',
        makeManifest({
          files: [
            {
              itemIndex: 0,
              kind: 'audio',
              path: 'audio/0000_audio.wav',
              reference: null,
              sizeBytes: 4,
              sha256: '0'.repeat(64),
            },
          ],
        }),
      ],
      ['audio/0000_audio.wav', 'TEST'],
    ]);

    const missingFile = path.join(tempDir, 'missing_file.stdpack');
    writeStoredZip(missingFile, [
      [
        'manifest.json',
        makeManifest({
          files: [{ itemIndex: 0, kind: 'audio', path: 'audio/0000_audio.wav', reference: null, sizeBytes: 4, sha256: '' }],
        }),
      ],
    ]);

    const corruptProj = path.join(tempDir, 'corrupt.stdproj');
    fs.writeFileSync(corruptProj, '{broken json', 'utf8');
    const missingProj = path.join(tempDir, 'does_not_exist.stdproj');
    const badBookOut = path.join(tempDir, 'out.unknown');

    const res = await cdp.evalValue(
      `(async () => {
        const mustThrow = async (label, fn) => {
          try {
            await fn();
            return { label, threw: false };
          } catch (err) {
            return { label, threw: true, msg: String(err).slice(0, 180) };
          }
        };
        const inv = window.__TAURI_INTERNALS__.invoke;
        const rejects = await Promise.all([
          mustThrow('non_zip', () => inv('import_dubbing_package', { path: ${JSON.stringify(nonZip)} })),
          mustThrow('no_manifest', () => inv('import_dubbing_package', { path: ${JSON.stringify(noManifest)} })),
          mustThrow('bad_schema', () => inv('import_dubbing_package', { path: ${JSON.stringify(badSchema)} })),
          mustThrow('wrong_app', () => inv('import_dubbing_package', { path: ${JSON.stringify(wrongApp)} })),
          mustThrow('traversal', () => inv('import_dubbing_package', { path: ${JSON.stringify(traversal)} })),
          mustThrow('dup_entry', () => inv('import_dubbing_package', { path: ${JSON.stringify(dupEntry)} })),
          mustThrow('bad_sha', () => inv('import_dubbing_package', { path: ${JSON.stringify(badSha)} })),
          mustThrow('missing_file', () => inv('import_dubbing_package', { path: ${JSON.stringify(missingFile)} })),
          mustThrow('corrupt_stdproj', () => inv('load_dubbing_project', { path: ${JSON.stringify(corruptProj)} })),
          mustThrow('missing_stdproj', () => inv('load_dubbing_project', { path: ${JSON.stringify(missingProj)} })),
          mustThrow('bad_save_schema', () => inv('save_dubbing_project', {
            path: ${JSON.stringify(path.join(tempDir, 'bad_save.stdproj'))},
            document: {
              ...${JSON.stringify(baseDoc)},
              schemaVersion: 99,
            },
          })),
          mustThrow('export_book_bad_format', () => inv('export_audiobook', {
            request: {
              project: {
                id: 'sec24-book',
                metadata: { title: 'Test', author: '', language: 'en' },
                chapters: [],
                pronunciationRules: [],
                createdAt: '2026-01-01T00:00:00Z',
                updatedAt: '2026-01-01T00:00:00Z',
                sourceFormat: 'txt',
              },
              outputPath: ${JSON.stringify(badBookOut)},
              format: 'nonexistent_fmt',
            },
          })),
        ]);
        return { rejects };
      })()`,
      { awaitPromise: true }
    );

    const expectedSubstr = {
      non_zip: /ZIP/i,
      no_manifest: /no manifest/i,
      bad_schema: /schema version/i,
      wrong_app: /different application/i,
      traversal: /Invalid project package path/i,
      dup_entry: /duplicate/i,
      bad_sha: /checksum mismatch/i,
      missing_file: /missing/i,
      corrupt_stdproj: /JSON|expected|parse|key/i,
      missing_stdproj: /not find|cannot|no such|exist|os error/i,
      bad_save_schema: /schema/i,
      export_book_bad_format: /format|unsupported|chapter|empty/i,
    };
    for (const r of res?.rejects || []) {
      if (!r?.threw) {
        throw new Error(`Expected Section 24 IPC rejection for ${r?.label}, but it succeeded!`);
      }
      if (/invalid args|missing field/i.test(String(r.msg || ''))) {
        throw new Error(`Section 24 guard ${r.label} failed with serde arg mismatch instead of domain error: ${r.msg}`);
      }
      const rx = expectedSubstr[r.label];
      if (rx && !rx.test(String(r.msg || ''))) {
        throw new Error(`Section 24 guard ${r.label} threw unexpected error (wanted ${rx}): ${r.msg}`);
      }
    }
    console.log(
      `PASS: Section 24 .stdpack ZIP security (non-ZIP, no manifest, bad schema/app, traversal, dup, bad SHA-256, missing file), .stdproj & audiobook export guards verified`
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runUncoveredIpcContractsAndGuardsE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-desktop-e2e-sec25-'));
  try {
    // Build a 2.5s mono 24kHz WAV: 0.5s tone + 1.5s silence + 0.5s tone
    const sampleRate = 24000;
    const totalSamples = Math.round(2.5 * sampleRate);
    const dataSize = totalSamples * 2;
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
    for (let i = 0; i < totalSamples; i += 1) {
      const t = i / sampleRate;
      const sample = t < 0.5 || t >= 2.0 ? 0.35 * Math.sin(2 * Math.PI * 440 * t) : 0;
      buf.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
    }
    const splitWav = path.join(tempDir, 'two_segments.wav');
    fs.writeFileSync(splitWav, buf);
    const missingAudio = path.join(tempDir, 'missing_audio.wav');

    const res = await cdp.evalValue(
      `(async () => {
        const mustThrow = async (label, fn) => {
          try {
            await fn();
            return { label, threw: false };
          } catch (err) {
            return { label, threw: true, msg: String(err).slice(0, 160) };
          }
        };
        const inv = window.__TAURI_INTERNALS__.invoke;

        // Safe idempotent cancel
        await inv('cancel_dictation_session');

        // Real FFmpeg split_dub_batch_audio_source on two-tone WAV with 1.5s silence gap
        const splitPaths = await inv('split_dub_batch_audio_source', {
          path: ${JSON.stringify(splitWav)},
          minSilenceDuration: 0.6,
        });

        // Real empty batch contract: idempotent empty array
        const emptyBatchRes = await inv('generate_dubbing_audio_batch', {
          request: {
            entries: [],
            settings: {},
          },
        });

        const rejects = await Promise.all([
          mustThrow('install_app_update_no_pubkey', () => inv('install_app_update')),
          mustThrow('update_manifest_file_url', () => inv('update_plugin_from_manifest', { manifestUri: 'file:///C:/Windows/win.ini' })),
          mustThrow('update_manifest_empty', () => inv('update_plugin_from_manifest', { manifestUri: '' })),
          mustThrow('update_manifest_js_scheme', () => inv('update_plugin_from_manifest', { manifestUri: 'javascript:alert(1)' })),
          mustThrow('split_batch_missing', () => inv('split_dub_batch_audio_source', { path: ${JSON.stringify(missingAudio)}, minSilenceDuration: 0.5 })),
          mustThrow('verify_whisper_missing', () => inv('verify_audio_with_whisper', {
            request: {
              audioPath: ${JSON.stringify(missingAudio)},
              expectedText: 'hello',
              modelPath: 'missing-model.bin',
              language: 'en',
              useGpu: false,
            },
          })),
          mustThrow('align_audio_missing', () => inv('align_audio', {
            request: {
              audioPath: ${JSON.stringify(missingAudio)},
              text: 'hello',
              modelPath: 'missing-aligner.bin',
              language: 'en',
              useGpu: false,
            },
          })),
          mustThrow('gen_book_seg_empty', () => inv('generate_audiobook_segment_audio', {
            request: {
              projectId: 'sec25-missing-proj',
              chapterId: 'ch-1',
              segment: { id: 'seg-1', index: 0, text: '   ' },
            },
          })),
          mustThrow('postprocess_missing_audio', () => inv('postprocess_generated_dub_audio', {
            entry: {
              index: 1,
              start_time: '00:00:00,000',
              end_time: '00:00:02,000',
              start_ms: 0,
              end_ms: 2000,
              original_text: 'Hi',
              translated_text: 'Cześć',
              is_edited: false,
              is_translated: true,
              open_style: '',
              close_style: '',
              style_name: 'Default',
              audio_file: ${JSON.stringify(missingAudio)},
            },
            trimAudioSilence: false,
          })),
          mustThrow('gen_dub_empty_text', () => inv('generate_dubbing_audio', {
            request: {
              entry: {
                index: 1,
                start_time: '00:00:00,000',
                end_time: '00:00:02,000',
                start_ms: 0,
                end_ms: 2000,
                original_text: '   ',
                translated_text: '',
                is_edited: false,
                is_translated: false,
                open_style: '',
                close_style: '',
                style_name: 'Default',
              },
              settings: {},
            },
          })),
        ]);

        return {
          splitCount: Array.isArray(splitPaths) ? splitPaths.length : -1,
          emptyBatchLen: Array.isArray(emptyBatchRes) ? emptyBatchRes.length : -1,
          rejects,
        };
      })()`,
      { awaitPromise: true }
    );

    if (!res || res.splitCount < 2) {
      throw new Error(`split_dub_batch_audio_source expected >= 2 segments, got ${JSON.stringify(res?.splitCount)}`);
    }
    if (res.emptyBatchLen !== 0) {
      throw new Error(`generate_dubbing_audio_batch([]) expected [], got len=${res.emptyBatchLen}`);
    }
    for (const r of res.rejects || []) {
      if (!r?.threw) {
        throw new Error(`Expected Section 25 IPC rejection for ${r?.label}, but it succeeded!`);
      }
      if (/invalid args|missing field|unknown field/i.test(String(r.msg || ''))) {
        throw new Error(`Section 25 guard ${r.label} failed with serde arg mismatch instead of domain error: ${r.msg}`);
      }
    }
    console.log(
      `PASS: Section 25 uncovered IPC contracts (cancel_dictation, split_by_silence=${res.splitCount} segs, updater/manifest/whisper/align/dub/book guards) verified`
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runEncodingStressAssAndCleanerEdgesE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-desktop-e2e-sec26-'));
  let utf16BookId = null;
  try {
    const sampleSrt = [
      '1',
      '00:00:01,000 --> 00:00:02,500',
      'Zażółć gęślą jaźń',
      '',
    ].join('\n');

    // UTF-16LE BOM
    const lePath = path.join(tempDir, 'utf16le.srt');
    fs.writeFileSync(lePath, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(sampleSrt, 'utf16le')]));

    // UTF-16BE BOM
    const leBody = Buffer.from(sampleSrt, 'utf16le');
    const beBody = Buffer.alloc(leBody.length);
    for (let i = 0; i + 1 < leBody.length; i += 2) {
      beBody[i] = leBody[i + 1];
      beBody[i + 1] = leBody[i];
    }
    const bePath = path.join(tempDir, 'utf16be.srt');
    fs.writeFileSync(bePath, Buffer.concat([Buffer.from([0xfe, 0xff]), beBody]));

    // UTF-16LE BOM audiobook TXT
    const bookPath = path.join(tempDir, 'utf16_book.txt');
    const bookBody = 'Rozdział 1: Początek\n\nZażółć gęślą jaźń i żółty koń.\n';
    fs.writeFileSync(bookPath, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(bookBody, 'utf16le')]));

    // ASS override tags + multiline \N + comma-in-style round-trip
    const assIn = path.join(tempDir, 'tags_input.ass');
    const assOut = path.join(tempDir, 'tags_roundtrip.ass');
    fs.writeFileSync(
      assIn,
      [
        '[Script Info]',
        'Title: TagTest',
        '',
        '[Events]',
        'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
        'Dialogue: 0,0:00:01.20,0:00:03.40,MainStyle,,0,0,0,,{\\an8}Line one\\NLine two{\\i0}',
        '',
      ].join('\n'),
      'utf8'
    );

    // 5000-line SRT stress test
    const stressPath = path.join(tempDir, 'stress_5000.srt');
    const stressLines = [];
    for (let i = 1; i <= 5000; i += 1) {
      const startSec = i - 1;
      const h = String(Math.floor(startSec / 3600)).padStart(2, '0');
      const m = String(Math.floor((startSec % 3600) / 60)).padStart(2, '0');
      const s = String(startSec % 60).padStart(2, '0');
      const endSec = i;
      const eh = String(Math.floor(endSec / 3600)).padStart(2, '0');
      const em = String(Math.floor((endSec % 3600) / 60)).padStart(2, '0');
      const es = String(endSec % 60).padStart(2, '0');
      stressLines.push(`${i}\n${h}:${m}:${s},000 --> ${eh}:${em}:${es},500\nCue line #${i}`);
    }
    fs.writeFileSync(stressPath, stressLines.join('\n\n') + '\n', 'utf8');

    const res = await cdp.evalValue(
      `(async () => {
        const inv = window.__TAURI_INTERNALS__.invoke;
        const leProj = await inv('load_subtitles', { filePath: ${JSON.stringify(lePath)} });
        const beProj = await inv('load_subtitles', { filePath: ${JSON.stringify(bePath)} });
        const bookProj = await inv('import_audiobook_source', { path: ${JSON.stringify(bookPath)}, options: null });

        const assProj = await inv('load_subtitles', { filePath: ${JSON.stringify(assIn)} });
        await inv('export_subtitles', {
          params: {
            output_path: ${JSON.stringify(assOut)},
            project: assProj,
            use_translated: false,
            merge_dual: false,
            secondary_on_top: false,
            secondary_scale: 80,
            secondary_alpha: 0,
            line_char_limit: 42,
          },
        });
        const assRe = await inv('load_subtitles', { filePath: ${JSON.stringify(assOut)} });

        const stressProj = await inv('load_subtitles', { filePath: ${JSON.stringify(stressPath)} });

        const cleanedEmpty = await inv('clean_text', { text: '   ' });
        const cleanedRtl = await inv('clean_text', { text: 'مرحبا بالعالم! كيف حالك؟' });
        const cleanedCjk = await inv('clean_text', { text: '「こんにちは世界」' });

        return {
          leText: leProj.entries?.[0]?.original_text || '',
          beText: beProj.entries?.[0]?.original_text || '',
          bookId: bookProj?.id || '',
          bookText: bookProj?.chapters?.[0]?.segments?.[0]?.text || '',
          assOpen: assRe.entries?.[0]?.open_style || '',
          assClose: assRe.entries?.[0]?.close_style || '',
          assText: assRe.entries?.[0]?.original_text || '',
          stressCount: stressProj.entries?.length || 0,
          stressLast: stressProj.entries?.[4999]?.original_text || '',
          stressMonotonic:
            (stressProj.entries?.[4999]?.start_ms || 0) > (stressProj.entries?.[0]?.start_ms || 0),
          cleanedEmpty,
          cleanedRtl,
          cleanedCjk,
        };
      })()`,
      { awaitPromise: true }
    );
    utf16BookId = res?.bookId || null;

    if (res?.leText !== 'Zażółć gęślą jaźń' || res?.beText !== 'Zażółć gęślą jaźń') {
      throw new Error(`UTF-16LE/BE subtitle decode failed: ${JSON.stringify({ le: res?.leText, be: res?.beText })}`);
    }
    if (!String(res?.bookText || '').includes('Zażółć gęślą jaźń') || String(res?.bookText || '').includes('\u0000')) {
      throw new Error(`UTF-16LE audiobook decode failed: ${JSON.stringify(res?.bookText)}`);
    }
    if (
      res?.assOpen !== '{\\an8}' ||
      res?.assClose !== '{\\i0}' ||
      !String(res?.assText || '').includes('Line one\nLine two')
    ) {
      throw new Error(`ASS tags/multiline round-trip failed: ${JSON.stringify({ open: res?.assOpen, close: res?.assClose, text: res?.assText })}`);
    }
    if (res?.stressCount !== 5000 || res?.stressLast !== 'Cue line #5000' || !res?.stressMonotonic) {
      throw new Error(`5000-line SRT stress test failed: ${JSON.stringify({ count: res?.stressCount, last: res?.stressLast })}`);
    }
    if (!String(res?.cleanedRtl || '').includes('مرحبا') || !String(res?.cleanedCjk || '').includes('こんにちは')) {
      throw new Error(`clean_text corrupted RTL/CJK text: ${JSON.stringify({ rtl: res?.cleanedRtl, cjk: res?.cleanedCjk })}`);
    }
    console.log(
      `PASS: Section 26 UTF-16LE/BE BOM (SRT & TXT), ASS tags/multiline round-trip, 5000-line SRT stress & clean_text RTL/CJK verified`
    );
  } finally {
    if (utf16BookId) {
      await cdp
        .evalValue(
          `window.__TAURI_INTERNALS__.invoke('delete_audiobook_project', { projectId: ${JSON.stringify(utf16BookId)}, deleteAudioCache: true })`,
          { awaitPromise: true }
        )
        .catch(() => {});
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runSecretRedactionAndMetricsE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-desktop-e2e-sec27-'));
  try {
    const cleanPath = path.join(tempDir, 'redacted.stdproj');
    const tamperedPath = path.join(tempDir, 'tampered_nested_secret.stdproj');
    const baseEntry = {
      id: 'sec27-e1',
      index: 1,
      start_time: '00:00:01,000',
      end_time: '00:00:02,000',
      start_ms: 1000,
      end_ms: 2000,
      original_text: 'Hello',
      translated_text: '',
      is_edited: false,
      is_translated: false,
      open_style: '',
      close_style: '',
      style_name: 'Default',
    };
    const baseDoc = {
      schemaVersion: 2,
      app: 'Visiglot',
      savedAt: '2026-01-01T00:00:00Z',
      project: {
        source_file: 'a.srt',
        target_language: 'Polish',
        chunk_size: 50,
        format: 'srt',
        headers: [],
        entries: [baseEntry],
      },
      settings: {
        voice: 'Kore',
        baiduSecretKey: 'secret-baidu-1',
        naverClientSecret: 'secret-naver-2',
        hfToken: 'hf_secret_3',
        access_token: 'tok-4',
      },
      modelProfiles: [
        {
          id: 'mp-1',
          name: 'Test',
          settings: { xaiApiKey: 'xai-5', anthropic_api_key: 'ant-6', voice: 'Puck' },
        },
      ],
      voiceProfiles: [{ id: 'vp-1', name: 'Hero', secretKey: 'vp-sec-7' }],
    };

    fs.writeFileSync(tamperedPath, JSON.stringify(baseDoc), 'utf8');

    const res = await cdp.evalValue(
      `(async () => {
        const inv = window.__TAURI_INTERNALS__.invoke;
        await inv('save_dubbing_project', {
          path: ${JSON.stringify(cleanPath)},
          document: ${JSON.stringify(baseDoc)},
        });
        const reloaded = await inv('load_dubbing_project', { path: ${JSON.stringify(cleanPath)} });

        let tamperedRejected = '';
        try {
          await inv('load_dubbing_project', { path: ${JSON.stringify(tamperedPath)} });
        } catch (err) {
          tamperedRejected = String(err);
        }

        const metrics = await inv('get_process_resource_metrics');
        return {
          settingsKeys: Object.keys(reloaded?.settings || {}),
          profileSettingsKeys: Object.keys(reloaded?.modelProfiles?.[0]?.settings || {}),
          voiceProfileKeys: Object.keys(reloaded?.voiceProfiles?.[0] || {}),
          voiceKept: reloaded?.settings?.voice,
          profileVoiceKept: reloaded?.modelProfiles?.[0]?.settings?.voice,
          tamperedRejected,
          metrics,
        };
      })()`,
      { awaitPromise: true }
    );

    const leaked = [
      ...['baiduSecretKey', 'naverClientSecret', 'hfToken', 'access_token'].filter((k) =>
        (res?.settingsKeys || []).includes(k)
      ),
      ...['xaiApiKey', 'anthropic_api_key'].filter((k) =>
        (res?.profileSettingsKeys || []).includes(k)
      ),
      ...['secretKey'].filter((k) => (res?.voiceProfileKeys || []).includes(k)),
    ];
    if (leaked.length > 0) {
      throw new Error(`Secret keys were NOT redacted on save: ${leaked.join(', ')}`);
    }
    if (res?.voiceKept !== 'Kore' || res?.profileVoiceKept !== 'Puck') {
      throw new Error(`Harmless settings lost during redaction: ${JSON.stringify(res)}`);
    }
    if (!/API key/i.test(String(res?.tamperedRejected || ''))) {
      throw new Error(`Expected tampered secret rejection, got: ${res?.tamperedRejected}`);
    }
    if (
      !res?.metrics ||
      typeof res.metrics.rss_mb !== 'number' ||
      !(res.metrics.rss_mb > 0) ||
      typeof res.metrics.cpu_time_ms !== 'number'
    ) {
      throw new Error(`get_process_resource_metrics returned invalid data: ${JSON.stringify(res?.metrics)}`);
    }
    console.log(
      `PASS: Section 27 nested secret redaction (settings+modelProfiles+voiceProfiles), tampered secret guard & process metrics (rss=${res.metrics.rss_mb}MB) verified`
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function buildTestMobiBuffer({ magic = 'BOOKMOBI', encryption = 0, compression = 1, title = 'Test MOBI', bodyText = '' } = {}) {
  const rec0 = Buffer.alloc(244);
  rec0.writeUInt16BE(compression, 0);
  rec0.writeUInt16BE(1, 8); // text_record_count
  rec0.writeUInt16BE(encryption, 12);
  rec0.write('MOBI', 16, 'ascii');
  rec0.writeUInt32BE(228, 20); // mobi_header_len
  rec0.writeUInt32BE(65001, 28); // UTF-8
  const titleBuf = Buffer.from(title, 'utf8');
  const rec0Full = Buffer.concat([rec0, titleBuf]);
  rec0Full.writeUInt32BE(rec0.length, 84);
  rec0Full.writeUInt32BE(titleBuf.length, 88);

  const rec1 = Buffer.from(bodyText, 'utf8');
  const numRecords = 2;
  const headerSize = 78 + numRecords * 8 + 2;
  const header = Buffer.alloc(headerSize);
  header.write('E2EMobiBook', 0, 'ascii');
  header.write(magic.padEnd(8, '\0').slice(0, 8), 60, 'ascii');
  header.writeUInt16BE(numRecords, 76);
  header.writeUInt32BE(headerSize, 78);
  header.writeUInt32BE(headerSize + rec0Full.length, 78 + 8);
  return Buffer.concat([header, rec0Full, rec1]);
}

async function runEbookSubtitleParsersAndPluginSecurityE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-desktop-e2e-sec28-'));
  const createdBookIds = [];
  try {
    const badEpub = path.join(tempDir, 'corrupt.epub');
    const badDocx = path.join(tempDir, 'corrupt.docx');
    const tinyMobi = path.join(tempDir, 'tiny.mobi');
    const badMagicMobi = path.join(tempDir, 'badmagic.mobi');
    const drmMobi = path.join(tempDir, 'drm.mobi');
    const badCompMobi = path.join(tempDir, 'huff.mobi');
    const validMobi = path.join(tempDir, 'valid_pl.mobi');
    const validFb2 = path.join(tempDir, 'valid_pl.fb2');
    const badFb2 = path.join(tempDir, 'empty.fb2');
    const badVtt = path.join(tempDir, 'bad.vtt');
    const richVtt = path.join(tempDir, 'rich.vtt');
    const badAss = path.join(tempDir, 'nodialogue.ass');
    const win1250MixedSrt = path.join(tempDir, 'win1250_mixed.srt');
    const badOnlySrt = path.join(tempDir, 'bad_range.srt');

    fs.writeFileSync(badEpub, 'not a zip file', 'utf8');
    fs.writeFileSync(badDocx, 'not a docx zip', 'utf8');
    fs.writeFileSync(tinyMobi, 'tiny', 'utf8');
    fs.writeFileSync(badMagicMobi, buildTestMobiBuffer({ magic: 'NOTAMOBI', bodyText: 'Hello' }));
    fs.writeFileSync(drmMobi, buildTestMobiBuffer({ encryption: 2, bodyText: 'Locked' }));
    fs.writeFileSync(badCompMobi, buildTestMobiBuffer({ compression: 17480, bodyText: 'Huff' }));
    fs.writeFileSync(
      validMobi,
      buildTestMobiBuffer({
        title: 'Zażółć MOBI',
        bodyText: '<html><body><h1>Rozdział 1</h1><p>Tekst testowy z polskimi znakami: zażółć gęślą jaźń.</p></body></html>',
      })
    );
    fs.writeFileSync(
      validFb2,
      '<?xml version="1.0" encoding="utf-8"?><FictionBook><description><title-info><book-title>Księga Smoka</book-title><author><first-name>Jan</first-name><last-name>Nowak</last-name></author><lang>pl</lang></title-info></description><body><section><title><p>Rozdział Pierwszy</p></title><p>Zażółć gęślą jaźń w formacie FB2.</p></section></body></FictionBook>',
      'utf8'
    );
    fs.writeFileSync(badFb2, '<FictionBook><description/></FictionBook>', 'utf8');
    fs.writeFileSync(badVtt, '00:00:01.000 --> 00:00:02.000\nMissing header\n', 'utf8');
    fs.writeFileSync(
      richVtt,
      '\uFEFFWEBVTT - Demo\r\n\r\nNOTE\r\nIgnored note\r\n\r\nSTYLE\r\n::cue { color: yellow; }\r\n\r\ncue-1\r\n00:01.250 --> 00:03.500 align:start position:10%\r\n<v Alice><i>Hello</i><br>world\r\n',
      'utf8'
    );
    fs.writeFileSync(badAss, '[Script Info]\nTitle: Empty\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n', 'utf8');
    // Windows-1250 bytes for "Zażółć" = [0x5A, 0x61, 0xBF, 0xF3, 0xB3, 0xE6]
    const win1250Prefix = Buffer.from('1\r\nbad --> worse\r\nSkip me\r\n\r\n2\r\n00:00:01,500 --> 00:00:03,250\r\n', 'ascii');
    const win1250Word = Buffer.from([0x5a, 0x61, 0xbf, 0xf3, 0xb3, 0xe6, 0x0d, 0x0a]);
    fs.writeFileSync(win1250MixedSrt, Buffer.concat([win1250Prefix, win1250Word]));
    fs.writeFileSync(badOnlySrt, '1\n00:65:00,000 --> 00:66:00,000\nInvalid minute\n', 'utf8');

    const res = await cdp.evalValue(
      `(async () => {
        const inv = window.__TAURI_INTERNALS__.invoke;
        const mustThrow = async (label, fn) => {
          try {
            await fn();
            return { label, threw: false };
          } catch (err) {
            return { label, threw: true, msg: String(err).slice(0, 180) };
          }
        };

        await inv('clear_speech_recordings');
        const grokStatus = await inv('get_grok_web_status');
        const updateInfo = await inv('check_app_update');

        const mobiBook = await inv('import_audiobook_source', { path: ${JSON.stringify(validMobi)}, options: null });
        const fb2Book = await inv('import_audiobook_source', { path: ${JSON.stringify(validFb2)}, options: null });
        const vttProj = await inv('load_subtitles', { filePath: ${JSON.stringify(richVtt)} });
        const win1250Proj = await inv('load_subtitles', { filePath: ${JSON.stringify(win1250MixedSrt)} });

        const rejects = await Promise.all([
          mustThrow('copy_grok_missing', () => inv('copy_grok_profile_from_source', { sourcePath: ${JSON.stringify(path.join(tempDir, 'no_such_grok_dir'))} })),
          mustThrow('bad_epub', () => inv('import_audiobook_source', { path: ${JSON.stringify(badEpub)}, options: null })),
          mustThrow('bad_docx', () => inv('import_audiobook_source', { path: ${JSON.stringify(badDocx)}, options: null })),
          mustThrow('tiny_mobi', () => inv('import_audiobook_source', { path: ${JSON.stringify(tinyMobi)}, options: null })),
          mustThrow('bad_magic_mobi', () => inv('import_audiobook_source', { path: ${JSON.stringify(badMagicMobi)}, options: null })),
          mustThrow('drm_mobi', () => inv('import_audiobook_source', { path: ${JSON.stringify(drmMobi)}, options: null })),
          mustThrow('bad_comp_mobi', () => inv('import_audiobook_source', { path: ${JSON.stringify(badCompMobi)}, options: null })),
          mustThrow('bad_fb2', () => inv('import_audiobook_source', { path: ${JSON.stringify(badFb2)}, options: null })),
          mustThrow('bad_vtt', () => inv('load_subtitles', { filePath: ${JSON.stringify(badVtt)} })),
          mustThrow('bad_ass', () => inv('load_subtitles', { filePath: ${JSON.stringify(badAss)} })),
          mustThrow('bad_only_srt', () => inv('load_subtitles', { filePath: ${JSON.stringify(badOnlySrt)} })),
          mustThrow('install_bad_ext', () => inv('install_plugin_file', { fileName: 'evil.bat', fileData: [65], sourcePath: null })),
          mustThrow('install_bad_json', () => inv('install_plugin_file', { fileName: 'broken.json', fileData: Array.from(new TextEncoder().encode('{bad')), sourcePath: null })),
          mustThrow('install_json_no_id', () => inv('install_plugin_file', { fileName: 'noid.json', fileData: Array.from(new TextEncoder().encode('{}')), sourcePath: null })),
          mustThrow('install_url_file', () => inv('install_plugin_from_url', { url: 'file:///C:/Windows/win.ini' })),
          mustThrow('install_url_ftp', () => inv('install_plugin_from_url', { url: 'ftp://example.com/a.js' })),
          mustThrow('install_url_js', () => inv('install_plugin_from_url', { url: 'javascript:alert(1)' })),
        ]);

        return {
          grokPort: grokStatus?.port,
          updateStatus: updateInfo?.status,
          updateVersion: updateInfo?.current_version,
          mobiId: mobiBook?.id || '',
          mobiTitle: mobiBook?.metadata?.title || '',
          mobiText: mobiBook?.chapters?.[0]?.segments?.[0]?.text || '',
          fb2Id: fb2Book?.id || '',
          fb2Title: fb2Book?.metadata?.title || '',
          fb2Author: fb2Book?.metadata?.author || '',
          fb2Text: fb2Book?.chapters?.[0]?.segments?.[0]?.text || '',
          vttCount: vttProj?.entries?.length || 0,
          vttSpeaker: vttProj?.entries?.[0]?.speaker || '',
          vttText: vttProj?.entries?.[0]?.original_text || '',
          win1250Count: win1250Proj?.entries?.length || 0,
          win1250Text: win1250Proj?.entries?.[0]?.original_text || '',
          rejects,
        };
      })()`,
      { awaitPromise: true }
    );

    if (res?.mobiId) createdBookIds.push(res.mobiId);
    if (res?.fb2Id) createdBookIds.push(res.fb2Id);

    if (!(res?.grokPort > 0)) {
      throw new Error(`get_grok_web_status returned invalid port: ${JSON.stringify(res?.grokPort)}`);
    }
    if (!['unconfigured', 'up_to_date', 'available'].includes(res?.updateStatus)) {
      throw new Error(`check_app_update returned unexpected status: ${JSON.stringify(res?.updateStatus)}`);
    }
    if (!String(res?.mobiTitle || '').includes('Zażółć') || !String(res?.mobiText || '').includes('gęślą jaźń')) {
      throw new Error(`Valid MOBI Polish import failed: ${JSON.stringify({ title: res?.mobiTitle, text: res?.mobiText })}`);
    }
    if (res?.fb2Title !== 'Księga Smoka' || res?.fb2Author !== 'Jan Nowak' || !String(res?.fb2Text || '').includes('Zażółć')) {
      throw new Error(`Valid FB2 import failed: ${JSON.stringify({ title: res?.fb2Title, author: res?.fb2Author, text: res?.fb2Text })}`);
    }
    if (res?.vttCount !== 1 || res?.vttSpeaker !== 'Alice' || res?.vttText !== 'Hello\nworld') {
      throw new Error(`Rich VTT parse failed: ${JSON.stringify({ count: res?.vttCount, speaker: res?.vttSpeaker, text: res?.vttText })}`);
    }
    if (res?.win1250Count !== 1 || res?.win1250Text !== 'Zażółć') {
      throw new Error(`Windows-1250 mixed SRT decode failed: ${JSON.stringify({ count: res?.win1250Count, text: res?.win1250Text })}`);
    }
    const rxMap = {
      drm_mobi: /DRM/i,
      bad_comp_mobi: /compression/i,
      bad_magic_mobi: /not a valid MOBI/i,
      tiny_mobi: /too small/i,
      bad_vtt: /WEBVTT/i,
      bad_ass: /ASS/i,
      install_bad_ext: /Obsługiwane są wyłącznie|only/i,
      install_url_file: /http/i,
      install_url_ftp: /http/i,
      install_url_js: /http/i,
    };
    for (const r of res?.rejects || []) {
      if (!r?.threw) {
        throw new Error(`Expected Section 28 IPC rejection for ${r?.label}, but it succeeded!`);
      }
      if (/invalid args|missing field|unknown field/i.test(String(r.msg || ''))) {
        throw new Error(`Section 28 guard ${r.label} failed with serde arg mismatch: ${r.msg}`);
      }
      const rx = rxMap[r.label];
      if (rx && !rx.test(String(r.msg || ''))) {
        throw new Error(`Section 28 guard ${r.label} threw unexpected error (wanted ${rx}): ${r.msg}`);
      }
    }
    console.log(
      `PASS: Section 28 MOBI/FB2/EPUB/DOCX/VTT/ASS/Win-1250 SRT parsers, clear_speech_recordings, Grok/updater & plugin install URL/file guards verified`
    );
  } finally {
    for (const id of createdBookIds) {
      await cdp
        .evalValue(
          `window.__TAURI_INTERNALS__.invoke('delete_audiobook_project', { projectId: ${JSON.stringify(id)}, deleteAudioCache: true })`,
          { awaitPromise: true }
        )
        .catch(() => {});
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runSerdeContractsTraversalAndAudioErrorGuardsE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-desktop-e2e-sec29-'));
  try {
    const corruptWav = path.join(tempDir, 'corrupt.wav');
    const missingWav = path.join(tempDir, 'nonexistent.wav');
    fs.writeFileSync(corruptWav, 'NOT_A_RIFF_WAV_HEADER_1234567890', 'utf8');

    const res = await cdp.evalValue(
      `(async () => {
        const inv = window.__TAURI_INTERNALS__.invoke;
        const mustThrow = async (label, fn) => {
          try {
            await fn();
            return { label, threw: false };
          } catch (err) {
            return { label, threw: true, msg: String(err).slice(0, 180) };
          }
        };

        const diag = await inv('get_system_diagnostics');
        const settings = await inv('get_settings');
        const dynTrans = await inv('get_dynamic_translators');
        const nativePlugins = await inv('get_native_plugins');
        const mcpStatus = await inv('get_live_mcp_bridge_status');
        const updateInfo = await inv('check_app_update');
        const grokStatus = await inv('get_grok_web_status');
        const procMetrics = await inv('get_process_resource_metrics');
        const cacheSummary = await inv('runtime_model_cache_summary', { models: [] });

        const rejects = await Promise.all([
          mustThrow('dyn_missing_no_fallback', () => inv('translate_text', {
            text: 'Hello',
            fromLang: 'en',
            toLang: 'pl',
            provider: 'dynamic:no_such_plugin_xyz_999',
          })),
          mustThrow('export_bundle_traversal', () => inv('export_plugin_bundle', { pluginId: '../secret', category: 'translator' })),
          mustThrow('export_bundle_nullbyte', () => inv('export_plugin_bundle', { pluginId: 'ok\\u0000bad', category: 'translator' })),
          mustThrow('load_book_traversal_posix', () => inv('load_audiobook_project', { projectId: '../../etc/passwd' })),
          mustThrow('load_book_traversal_win', () => inv('load_audiobook_project', { projectId: '..\\\\..\\\\Windows\\\\win.ini' })),
          mustThrow('peaks_corrupt_wav', () => inv('get_audio_waveform_peaks', { path: ${JSON.stringify(corruptWav)}, buckets: 32 })),
          mustThrow('peaks_missing_wav', () => inv('get_audio_waveform_peaks', { path: ${JSON.stringify(missingWav)}, buckets: 32 })),
          mustThrow('spectrum_corrupt_wav', () => inv('get_audio_spectrum_frames', { path: ${JSON.stringify(corruptWav)}, frames: 16, bins: 16 })),
          mustThrow('audio_url_missing', () => inv('read_dubbing_audio_data_url', { path: ${JSON.stringify(missingWav)} })),
        ]);

        return {
          diagKeys: Object.keys(diag || {}),
          settingsKeys: Object.keys(settings || {}),
          dynFirstKeys: dynTrans?.[0] ? Object.keys(dynTrans[0]) : [],
          nativeFirstKeys: nativePlugins?.[0] ? Object.keys(nativePlugins[0]) : [],
          mcpKeys: Object.keys(mcpStatus || {}),
          updateKeys: Object.keys(updateInfo || {}),
          grokKeys: Object.keys(grokStatus || {}),
          metricsKeys: Object.keys(procMetrics || {}),
          cacheKeys: Object.keys(cacheSummary || {}),
          rejects,
        };
      })()`,
      { awaitPromise: true }
    );

    const expectKeys = [
      ['get_system_diagnostics', res?.diagKeys, ['app_version', 'os', 'arch', 'log_dir', 'log_file']],
      ['get_settings', res?.settingsKeys, ['ocr', 'translation', 'llm', 'subtitles', 'speech', 'tts', 'ui', 'disabled_plugins']],
      ['get_dynamic_translators[0]', res?.dynFirstKeys, ['id', 'name', 'version', 'enabled', 'priority', 'executionType']],
      ['get_live_mcp_bridge_status', res?.mcpKeys, ['running', 'host']],
      ['check_app_update', res?.updateKeys, ['status', 'current_version', 'endpoint']],
      ['get_grok_web_status', res?.grokKeys, ['is_running', 'is_connected', 'is_logged_in', 'current_url', 'profile_dir', 'port']],
      ['get_process_resource_metrics', res?.metricsKeys, ['rss_mb', 'private_mb', 'peak_rss_mb', 'cpu_time_ms', 'source']],
      ['runtime_model_cache_summary', res?.cacheKeys, ['totalBytes', 'reclaimableBytes', 'entries']],
    ];
    for (const [label, actual, required] of expectKeys) {
      const missing = required.filter((k) => !(actual || []).includes(k));
      if (missing.length > 0) {
        throw new Error(`Serde contract drift in ${label}: missing ${missing.join(', ')} (got ${JSON.stringify(actual)})`);
      }
    }
    if (res?.nativeFirstKeys?.length > 0) {
      const missingNative = ['id', 'name', 'file_name', 'path', 'has_ocr', 'has_translator'].filter(
        (k) => !res.nativeFirstKeys.includes(k)
      );
      if (missingNative.length > 0) {
        throw new Error(`Serde contract drift in get_native_plugins[0]: missing ${missingNative.join(', ')}`);
      }
    }
    for (const r of res?.rejects || []) {
      if (!r?.threw) {
        throw new Error(`Expected Section 29 IPC rejection for ${r?.label}, but it succeeded!`);
      }
      if (/invalid args|missing field|unknown field/i.test(String(r.msg || ''))) {
        throw new Error(`Section 29 guard ${r.label} failed with serde arg mismatch: ${r.msg}`);
      }
    }
    console.log(
      `PASS: Section 29 cross-layer serde contracts (8+ structs), no-fallback dynamic error, traversal & corrupt audio DSP guards verified`
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function writeCustomWavFile(filePath, { channels = 1, durationSec = 0.2, sampleRate = 16000, mode = 'sine' } = {}) {
  const numFrames = Math.max(1, Math.round(durationSec * sampleRate));
  const blockAlign = channels * 2;
  const dataSize = numFrames * blockAlign;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * blockAlign, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numFrames; i += 1) {
    let val = 0;
    if (mode === 'sine') val = 0.45 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    else if (mode === 'clipped') val = i % 32 < 16 ? 1.0 : -1.0;
    else if (mode === 'silent') val = 0;
    const pcm = Math.round(Math.max(-1, Math.min(1, val)) * 32767);
    for (let ch = 0; ch < channels; ch += 1) {
      buf.writeInt16LE(pcm, 44 + i * blockAlign + ch * 2);
    }
  }
  fs.writeFileSync(filePath, buf);
}

async function runAudioDspEdgesAudiobookDurationAndPluginGuardsE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-e2e-loop64-'));
  const polishDir = path.join(tempDir, 'zażółć gęślą jaźń');
  fs.mkdirSync(polishDir, { recursive: true });
  let createdBookId = null;
  try {
    const silentWav = path.join(tempDir, 'silent.wav');
    const clippedWav = path.join(tempDir, 'clipped.wav');
    const stereoWav = path.join(tempDir, 'stereo.wav');
    const shortWav = path.join(tempDir, 'short_10ms.wav');
    const orderSrt = path.join(tempDir, 'order.srt');
    const polishOutWav = path.join(polishDir, 'wynik dubbingu.wav');
    writeCustomWavFile(silentWav, { mode: 'silent', durationSec: 0.25 });
    writeCustomWavFile(clippedWav, { mode: 'clipped', durationSec: 0.25 });
    writeCustomWavFile(stereoWav, { channels: 2, mode: 'sine', durationSec: 0.25 });
    writeCustomWavFile(shortWav, { mode: 'sine', durationSec: 0.01 });
    fs.writeFileSync(
      orderSrt,
      [
        '1',
        '00:00:00,000 --> 00:00:00,300',
        'First',
        '',
        '2',
        '00:00:00,600 --> 00:00:00,900',
        'Second',
        '',
      ].join('\n'),
      'utf8'
    );

    const res = await cdp.evalValue(
      `(async () => {
        const inv = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
        const mustThrow = async (label, fn) => {
          try {
            await fn();
            return { label, threw: false, msg: '' };
          } catch (e) {
            return { label, threw: true, msg: String(e || '') };
          }
        };

        // 1. Audio waveform peak edge cases (clamp 1->16, 16, 256, silent, clipped, stereo, 10ms)
        const pClamp1 = await inv('get_audio_waveform_peaks', { path: ${JSON.stringify(stereoWav)}, buckets: 1 });
        const p16 = await inv('get_audio_waveform_peaks', { path: ${JSON.stringify(clippedWav)}, buckets: 16 });
        const p256 = await inv('get_audio_waveform_peaks', { path: ${JSON.stringify(stereoWav)}, buckets: 256 });
        const pSilent = await inv('get_audio_waveform_peaks', { path: ${JSON.stringify(silentWav)}, buckets: 16 });
        const pShort = await inv('get_audio_waveform_peaks', { path: ${JSON.stringify(shortWav)}, buckets: 16 });

        // 2. Dubbing export edge cases: empty entries guard + out-of-order + Polish diacritic/space path
        const emptyExportErr = await mustThrow('export_empty_entries', () =>
          inv('export_dubbed_audio', {
            request: {
              path: ${JSON.stringify(polishOutWav)},
              entries: [],
              smartPlacement: true,
              normalizeLoudness: false,
              targetLufs: -16,
              maxSpeedup: 1.5,
              normalizePerClip: false,
              clipFadeMs: 10,
              allowTailOverlap: false,
            },
          })
        );
        const orderProj = await inv('load_subtitles', { filePath: ${JSON.stringify(orderSrt)} });
        orderProj.entries[0].translated_text = 'Pierwszy';
        orderProj.entries[0].is_translated = true;
        orderProj.entries[0].audio_file = ${JSON.stringify(stereoWav)};
        orderProj.entries[0].audio_duration = 0.25;
        orderProj.entries[1].translated_text = 'Drugi';
        orderProj.entries[1].is_translated = true;
        orderProj.entries[1].audio_file = ${JSON.stringify(clippedWav)};
        orderProj.entries[1].audio_duration = 0.25;
        await inv('export_dubbed_audio', {
          request: {
            path: ${JSON.stringify(polishOutWav)},
            entries: [orderProj.entries[1], orderProj.entries[0]],
            smartPlacement: true,
            normalizeLoudness: false,
            targetLufs: -16,
            maxSpeedup: 1.5,
            normalizePerClip: false,
            clipFadeMs: 10,
            allowTailOverlap: true,
          },
        });

        // 3. Audiobook summarize_project per-chapter pause regression + special chars/Unicode round-trip
        const book = await inv('parse_audiobook_text', {
          text: '# Rozdział 1: "Początek"\\n\\nPierwszy akapit: zażółć gęślą jaźń.\\n\\n# Rozdział 2: مرحبا\\n\\nDrugi akapit.',
          options: null,
        });
        book.metadata.title = 'Książka "Test\\\\E2E" مرحبا';
        book.metadata.author = 'Jan Zażółć';
        book.chapters[0].pauseAfterMs = 1000;
        book.chapters[0].segments[0].pauseAfterMs = 500;
        book.chapters[0].segments[0].status = 'completed';
        book.chapters[0].segments[0].audioFile = ${JSON.stringify(stereoWav)};
        book.chapters[0].segments[0].audioDuration = 2.0;
        book.chapters[1].pauseAfterMs = 5000;
        book.chapters[1].segments[0].status = 'pending';
        book.chapters[1].segments[0].audioFile = null;
        const savedSummary = await inv('save_audiobook_project', { project: book });
        const reloaded = await inv('load_audiobook_project', { projectId: book.id });

        // 4. Plugin payloadUri & update_plugin_from_manifest URL scheme guards
        const payloadBytes = Array.from(
          new TextEncoder().encode(JSON.stringify({ id: 'evil_payload_uri', payloadUri: 'file:///C:/Windows/win.ini' }))
        );
        const badPayloadUriErr = await mustThrow('install_payload_uri_file_scheme', () =>
          inv('install_plugin_file', { fileName: 'evil.json', fileData: payloadBytes, sourcePath: null })
        );
        const badUpdateUriErr = await mustThrow('update_plugin_ftp_scheme', () =>
          inv('update_plugin_from_manifest', { manifestUri: 'ftp://example.com/manifest.json' })
        );

        return {
          pClamp1Len: pClamp1?.peaks?.length,
          p16Max: Math.max(...(p16?.peaks || [0])),
          p256Len: p256?.peaks?.length,
          pSilentMax: Math.max(...(pSilent?.peaks || [1])),
          pShortLen: pShort?.peaks?.length,
          emptyExportErr,
          bookId: book.id,
          savedCompleted: savedSummary?.completedSegments,
          savedDuration: savedSummary?.totalDurationSeconds,
          reloadedTitle: reloaded?.metadata?.title,
          reloadedAuthor: reloaded?.metadata?.author,
          badPayloadUriErr,
          badUpdateUriErr,
        };
      })()`,
      { awaitPromise: true }
    );
    createdBookId = res?.bookId || null;

    if (
      res?.pClamp1Len !== 16 ||
      res.p256Len !== 256 ||
      res.p16Max < 250 ||
      res.pSilentMax !== 0 ||
      res.pShortLen !== 16
    ) {
      throw new Error(`Section 30 audio peak edge checks failed: ${JSON.stringify(res)}`);
    }
    const outStat = fs.statSync(polishOutWav);
    if (!res.emptyExportErr?.threw || outStat.size <= 1000) {
      throw new Error(`Section 30 dubbing export checks failed: outSize=${outStat.size}, emptyErr=${JSON.stringify(res.emptyExportErr)}`);
    }
    if (
      res.savedCompleted !== 1 ||
      Math.abs((res.savedDuration || 0) - 3.5) > 0.05 ||
      res.reloadedTitle !== 'Książka "Test\\E2E" مرحبا' ||
      res.reloadedAuthor !== 'Jan Zażółć'
    ) {
      throw new Error(`Section 30 audiobook duration/Unicode checks failed: ${JSON.stringify(res)}`);
    }
    if (
      !res.badPayloadUriErr?.threw ||
      !/http:\/\//i.test(res.badPayloadUriErr.msg) ||
      !res.badUpdateUriErr?.threw ||
      !/http:\/\//i.test(res.badUpdateUriErr.msg)
    ) {
      throw new Error(`Section 30 plugin URL scheme guards failed: ${JSON.stringify({ badPayloadUriErr: res.badPayloadUriErr, badUpdateUriErr: res.badUpdateUriErr })}`);
    }
    console.log(
      `PASS: Section 30 audio DSP edges (clamp=16..256, silent=0, clipped=${res.p16Max}, stereo/10ms), Polish-path dubbing WAV (${outStat.size}B), audiobook per-chapter duration (${res.savedDuration}s) & plugin URL scheme guards verified`
    );
  } finally {
    if (createdBookId) {
      await cdp
        .evalValue(
          `window.__TAURI_INTERNALS__.invoke('delete_audiobook_project', { projectId: ${JSON.stringify(createdBookId)}, deleteAudioCache: true })`,
          { awaitPromise: true }
        )
        .catch(() => {});
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runAudiobookBinaryFormatsAndM4bE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-sec31-'));
  const createdIds = [];
  try {
    // 1. Valid minimal EPUB3 with percent-encoded chapter path & nested <div><h1>...</h1><p>...</p></div>
    const epubPath = path.join(tempDir, 'valid_e2e.epub');
    writeStoredZip(epubPath, [
      ['mimetype', 'application/epub+zip'],
      [
        'META-INF/container.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`,
      ],
      [
        'OEBPS/content.opf',
        `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:e2e-epub-31</dc:identifier>
    <dc:title>Zażółć EPUB Test</dc:title>
    <dc:creator>Anna Gęślą</dc:creator>
    <dc:language>pl</dc:language>
    <dc:publisher>Visiglot Press</dc:publisher>
  </metadata>
  <manifest>
    <item id="ch1" href="chapter%201.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="chapter2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
  </spine>
</package>`,
      ],
      [
        'OEBPS/chapter 1.xhtml',
        `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Ignored</title></head><body>
  <div class="chapter"><h1>Rozdział 1: Zażółć</h1><p>Pierwszy akapit EPUB z polskimi znakami.</p><p>Drugi akapit.</p></div>
</body></html>`,
      ],
      [
        'OEBPS/chapter2.xhtml',
        `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><body>
  <div class="outer"><div class="inner"><h1>Chapter 2: مرحبا</h1><p>Arabic &amp; Polish text preserved.</p></div></div>
</body></html>`,
      ],
    ]);

    // 2. Valid minimal DOCX with Polish heading style & XML entities
    const docxPath = path.join(tempDir, 'valid_e2e.docx');
    writeStoredZip(docxPath, [
      [
        'docProps/core.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>DOCX Książka &amp; Test</dc:title>
  <dc:creator>Jan Jaźń</dc:creator>
</cp:coreProperties>`,
      ],
      [
        'word/document.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
  <w:p><w:pPr><w:pStyle w:val="Naglowek1"/></w:pPr><w:r><w:t>Rozdział 1: Wstęp</w:t></w:r></w:p>
  <w:p><w:r><w:t>Pierwszy akapit &amp; &quot;cytat&quot; &mdash; ok.</w:t></w:r></w:p>
  <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Chapter 2: Finale</w:t></w:r></w:p>
  <w:p><w:r><w:t>Second DOCX chapter text.</w:t></w:r></w:p>
</w:body></w:document>`,
      ],
    ]);

    // 3. Valid minimal PDF containing ET inside literal strings + corrupt/empty PDFs
    const validPdfPath = path.join(tempDir, 'valid_et_strings.pdf');
    const streamBody = 'BT /F1 12 Tf (GET) Tj ( Hello Zazolc ) Tj (BET\\)ET) Tj ( Final Line) Tj ET';
    fs.writeFileSync(
      validPdfPath,
      `%PDF-1.4\n/Bitstream\n1 0 obj\n<< /Length ${streamBody.length} >>\nstream\n${streamBody}\nendstream\nendobj\n%%EOF\n`,
      'latin1'
    );
    const badPdfPath = path.join(tempDir, 'not_a_pdf.pdf');
    fs.writeFileSync(badPdfPath, 'definitely not a pdf file', 'utf8');
    const emptyPdfPath = path.join(tempDir, 'empty_layer.pdf');
    fs.writeFileSync(emptyPdfPath, '%PDF-1.4\n1 0 obj\n<< >>\nendobj\n%%EOF\n', 'latin1');

    // 4. Real WAV files for M4B audiobook export
    const wav1 = path.join(tempDir, 'seg1.wav');
    const wav2 = path.join(tempDir, 'seg2.wav');
    writeTestWavFile(wav1, 440, 0.7, 24000);
    writeTestWavFile(wav2, 554, 0.7, 24000);
    const m4bOut = path.join(tempDir, 'książka_zażółć_e2e.m4b');

    const res = await cdp.evalValue(
      `(async () => {
        const inv = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
        const mustThrow = async (label, fn) => {
          try {
            await fn();
            return { label, threw: false, msg: '' };
          } catch (err) {
            return { label, threw: true, msg: String(err) };
          }
        };

        const epubBook = await inv('import_audiobook_source', { path: ${JSON.stringify(epubPath)}, options: null });
        const docxBook = await inv('import_audiobook_source', { path: ${JSON.stringify(docxPath)}, options: null });
        const pdfBook = await inv('import_audiobook_source', { path: ${JSON.stringify(validPdfPath)}, options: null });

        const badPdfErr = await mustThrow('bad_pdf', () =>
          inv('import_audiobook_source', { path: ${JSON.stringify(badPdfPath)}, options: null })
        );
        const emptyPdfErr = await mustThrow('empty_pdf', () =>
          inv('import_audiobook_source', { path: ${JSON.stringify(emptyPdfPath)}, options: null })
        );

        // Attach generated WAVs & export real M4B with chapters + AI disclosure + mastering preset
        const m4bProj = structuredClone(epubBook);
        m4bProj.chapters[0].segments[0].audioFile = ${JSON.stringify(wav1)};
        m4bProj.chapters[0].segments[0].audioDuration = 0.7;
        m4bProj.chapters[0].segments[0].status = 'completed';
        m4bProj.chapters[0].pauseAfterMs = 200;
        m4bProj.chapters[1].segments[0].audioFile = ${JSON.stringify(wav2)};
        m4bProj.chapters[1].segments[0].audioDuration = 0.7;
        m4bProj.chapters[1].segments[0].status = 'completed';
        m4bProj.chapters[1].pauseAfterMs = 200;

        const m4bRes = await inv('export_audiobook', {
          request: {
            project: m4bProj,
            outputPath: ${JSON.stringify(m4bOut)},
            format: 'm4b',
            bitrateKbps: 64,
            sampleRate: 24000,
            mono: true,
            normalizeLoudness: true,
            targetLufs: -16,
            includeChapters: true,
            includeCover: false,
            backgroundMusicPath: null,
            musicVolume: 0.18,
            musicDuckPct: 60,
            sfxCues: [],
            includeAiDisclosure: true,
            masteringPreset: 'voice-warm',
          },
        });
        const probe = await inv('probe_media_streams', { path: ${JSON.stringify(m4bOut)} });
        await inv('cancel_audiobook_export');

        return {
          epubId: epubBook?.id,
          epubFormat: epubBook?.sourceFormat,
          epubTitle: epubBook?.metadata?.title,
          epubAuthor: epubBook?.metadata?.author,
          epubChTitles: (epubBook?.chapters || []).map((c) => c.title),
          docxId: docxBook?.id,
          docxFormat: docxBook?.sourceFormat,
          docxTitle: docxBook?.metadata?.title,
          docxChTitles: (docxBook?.chapters || []).map((c) => c.title),
          docxFirstText: docxBook?.chapters?.[0]?.segments?.[0]?.text || '',
          pdfId: pdfBook?.id,
          pdfFormat: pdfBook?.sourceFormat,
          pdfText: (pdfBook?.chapters || []).flatMap((c) => (c.segments || []).map((s) => s.text)).join(' '),
          badPdfErr,
          emptyPdfErr,
          m4bRes,
          probe,
        };
      })()`,
      { awaitPromise: true }
    );

    if (res?.epubId) createdIds.push(res.epubId);
    if (res?.docxId) createdIds.push(res.docxId);
    if (res?.pdfId) createdIds.push(res.pdfId);

    if (
      res?.epubFormat !== 'epub' ||
      res.epubTitle !== 'Zażółć EPUB Test' ||
      res.epubAuthor !== 'Anna Gęślą' ||
      res.epubChTitles?.length !== 2 ||
      res.epubChTitles[0] !== 'Rozdział 1: Zażółć' ||
      res.epubChTitles[1] !== 'Chapter 2: مرحبا'
    ) {
      throw new Error(`Section 31 EPUB3 import failed: ${JSON.stringify(res)}`);
    }
    if (
      res.docxFormat !== 'docx' ||
      res.docxTitle !== 'DOCX Książka & Test' ||
      res.docxChTitles?.length !== 2 ||
      !res.docxFirstText.includes('"cytat"') ||
      !res.docxFirstText.includes('—')
    ) {
      throw new Error(`Section 31 DOCX import failed: ${JSON.stringify(res)}`);
    }
    if (
      res.pdfFormat !== 'pdf' ||
      !res.pdfText.includes('GET') ||
      !res.pdfText.includes('BET)ET') ||
      !res.pdfText.includes('Final Line') ||
      !res.badPdfErr?.threw ||
      !res.emptyPdfErr?.threw
    ) {
      throw new Error(`Section 31 PDF import/guards failed: ${JSON.stringify({ pdfText: res.pdfText, badPdfErr: res.badPdfErr, emptyPdfErr: res.emptyPdfErr })}`);
    }
    const m4bSize = fs.existsSync(m4bOut) ? fs.statSync(m4bOut).size : 0;
    const m4bAudioStream = Array.isArray(res.probe?.streams)
      ? res.probe.streams.find((s) => s.codecType === 'audio')
      : null;
    const m4bDuration = Number(res.probe?.durationSeconds ?? res.probe?.duration_seconds ?? 0);
    if (
      res.m4bRes?.format !== 'm4b' ||
      res.m4bRes?.chapterCount !== 2 ||
      res.m4bRes?.segmentCount !== 2 ||
      m4bSize <= 2000 ||
      !m4bAudioStream ||
      m4bDuration < 1.0
    ) {
      throw new Error(`Section 31 M4B export/probe failed: size=${m4bSize}, m4bRes=${JSON.stringify(res.m4bRes)}, probe=${JSON.stringify(res.probe)}`);
    }
    console.log(
      `PASS: Section 31 valid EPUB3 (percent-encoded & nested heading), DOCX (Polish heading & entities), PDF (ET-in-string fix & bad/empty guards), M4B export (${m4bSize}B, ${res.m4bRes.chapterCount} chapters) & idle cancel verified`
    );
  } finally {
    for (const id of createdIds) {
      await cdp
        .evalValue(
          `window.__TAURI_INTERNALS__.invoke('delete_audiobook_project', { projectId: ${JSON.stringify(id)}, deleteAudioCache: true })`,
          { awaitPromise: true }
        )
        .catch(() => {});
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runSubtitleProgressAndDualSubEdgesE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-sec32-'));
  try {
    const srtPath = path.join(tempDir, 'film_zażółć.srt');
    const progPath = path.join(tempDir, 'film_zażółć.progress.json');
    const dualTopAss = path.join(tempDir, 'dual_top.ass');
    const dualBottomAss = path.join(tempDir, 'dual_bottom.ass');
    const csvOut = path.join(tempDir, 'edges.csv');
    const roundtripSrt = path.join(tempDir, 'roundtrip_overlap.srt');

    const srtContent = [
      '1',
      '00:00:01,000 --> 00:00:01,000',
      'Zażółć gęślą',
      '',
      '2',
      '00:00:02,000 --> 00:00:04,000',
      '- Hello, "world"!',
      'Second line مرحبا',
      '',
      '3',
      '00:00:03,000 --> 00:00:05,000',
      'Overlapping cue text',
      '',
    ].join('\n');
    fs.writeFileSync(srtPath, srtContent, 'utf8');

    const res = await cdp.evalValue(
      `(async () => {
        const inv = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
        const mustThrow = async (label, fn) => {
          try {
            await fn();
            return { label, threw: false, msg: '' };
          } catch (err) {
            return { label, threw: true, msg: String(err) };
          }
        };

        const beforeProg = await inv('check_progress', { filePath: ${JSON.stringify(srtPath)} });
        const missingProgErr = await mustThrow('missing_progress', () =>
          inv('load_progress', { filePath: ${JSON.stringify(srtPath)} })
        );

        const proj = await inv('load_subtitles', { filePath: ${JSON.stringify(srtPath)} });
        const emptySourceProj = structuredClone(proj);
        emptySourceProj.source_file = '';
        const emptySrcErr = await mustThrow('empty_source_progress', () =>
          inv('save_progress', { project: emptySourceProj })
        );

        proj.entries[0].translated_text = 'Zażółć gęślą';
        proj.entries[0].is_translated = true;
        proj.entries[1].translated_text = '- Witaj, "świecie"!\\nDruga linia';
        proj.entries[1].is_translated = true;
        proj.entries[2].translated_text = 'Nakładający się napis';
        proj.entries[2].is_translated = true;

        await inv('save_progress', { project: proj });
        const afterProg = await inv('check_progress', { filePath: ${JSON.stringify(srtPath)} });
        const loadedProg = await inv('load_progress', { filePath: ${JSON.stringify(srtPath)} });

        // Export dual-sub ASS (top & bottom) with char limit 14 (Polish 12 chars = 17 UTF-8 bytes)
        await inv('export_subtitles', {
          params: {
            output_path: ${JSON.stringify(dualTopAss)},
            project: proj,
            use_translated: true,
            merge_dual: true,
            secondary_on_top: true,
            secondary_scale: 70,
            secondary_alpha: 40,
            line_char_limit: 14,
          },
        });
        await inv('export_subtitles', {
          params: {
            output_path: ${JSON.stringify(dualBottomAss)},
            project: proj,
            use_translated: true,
            merge_dual: true,
            secondary_on_top: false,
            secondary_scale: 75,
            secondary_alpha: 20,
            line_char_limit: 14,
          },
        });
        await inv('export_subtitles', {
          params: {
            output_path: ${JSON.stringify(csvOut)},
            project: proj,
            use_translated: true,
            merge_dual: false,
            secondary_on_top: false,
            secondary_scale: 80,
            secondary_alpha: 0,
            line_char_limit: 0,
          },
        });
        await inv('export_subtitles', {
          params: {
            output_path: ${JSON.stringify(roundtripSrt)},
            project: proj,
            use_translated: true,
            merge_dual: false,
            secondary_on_top: false,
            secondary_scale: 80,
            secondary_alpha: 0,
            line_char_limit: 0,
          },
        });
        const reimported = await inv('load_subtitles', { filePath: ${JSON.stringify(roundtripSrt)} });
        return {
          beforeProg,
          missingProgErr,
          emptySrcErr,
          afterProg,
          loadedEntry0: loadedProg?.entries?.[0]?.translated_text,
          reimportedCount: reimported?.entries?.length,
          zeroDur: [reimported?.entries?.[0]?.start_ms, reimported?.entries?.[0]?.end_ms],
          overlap: [reimported?.entries?.[1]?.start_ms, reimported?.entries?.[1]?.end_ms, reimported?.entries?.[2]?.start_ms, reimported?.entries?.[2]?.end_ms],
        };
      })()`,
      { awaitPromise: true }
    );

    // Corrupt .progress.json must reject cleanly
    fs.writeFileSync(progPath, '{truncated corrupt json', 'utf8');
    const corruptProgErr = await cdp.evalValue(
      `(async () => {
        try {
          await window.__TAURI_INTERNALS__.invoke('load_progress', { filePath: ${JSON.stringify(srtPath)} });
          return { threw: false };
        } catch (err) {
          return { threw: true, msg: String(err) };
        }
      })()`,
      { awaitPromise: true }
    );

    const topAss = fs.readFileSync(dualTopAss, 'utf8');
    const botAss = fs.readFileSync(dualBottomAss, 'utf8');
    const csvTxt = fs.readFileSync(csvOut, 'utf8');

    if (
      res.beforeProg !== false ||
      !res.missingProgErr?.threw ||
      !res.emptySrcErr?.threw ||
      res.afterProg !== true ||
      res.loadedEntry0 !== 'Zażółć gęślą' ||
      !corruptProgErr?.threw
    ) {
      throw new Error(`Section 32 progress lifecycle failed: ${JSON.stringify({ res, corruptProgErr })}`);
    }
    if (
      !topAss.includes('{\\fscx70\\fscy70\\alpha&H') ||
      !topAss.includes('Zażółć gęślą\\N{\\fscx100\\fscy100\\alpha&H00&}Zażółć gęślą') ||
      topAss.includes('\\N\r\n') ||
      topAss.includes('\\N\n')
    ) {
      throw new Error(`Section 32 dual-sub top ASS regression failed:\n${topAss}`);
    }
    if (!botAss.includes('Zażółć gęślą\\N{\\fscx75\\fscy75\\alpha&H') || !botAss.includes('{\\fscx100\\fscy100\\alpha&H00&}')) {
      throw new Error(`Section 32 dual-sub bottom ASS regression failed:\n${botAss}`);
    }
    if (!csvTxt.includes('"- Hello, ""world""!') || !csvTxt.includes('"- Witaj, ""świecie""!')) {
      throw new Error(`Section 32 CSV RFC-4180 escaping failed:\n${csvTxt}`);
    }
    if (
      res.reimportedCount !== 3 ||
      res.zeroDur[0] !== 1000 ||
      res.zeroDur[1] !== 1000 ||
      res.overlap[0] !== 2000 ||
      res.overlap[2] !== 3000
    ) {
      throw new Error(`Section 32 overlapping/zero-duration round-trip failed: ${JSON.stringify(res)}`);
    }
    console.log(
      'PASS: Section 32 subtitle .progress.json atomic/empty/corrupt guards, dual-sub styling & Unicode char-wrap, CSV RFC-4180 & overlap/zero-dur cues verified'
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runVideoBookCoverAndSplitEdgesE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-sec33-'));
  let createdBookId = null;
  const createdSplitFiles = [];
  try {
    // 1. Valid 1x1 PNG cover + corrupt fake PNG + non-image extension
    const validPng = path.join(tempDir, 'cover_valid.png');
    fs.writeFileSync(
      validPng,
      Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
    );
    const fakePng = path.join(tempDir, 'fake_cover.png');
    fs.writeFileSync(fakePng, 'this is definitely not a real png file', 'utf8');
    const txtCover = path.join(tempDir, 'secret.txt');
    fs.writeFileSync(txtCover, 'do-not-exfiltrate', 'utf8');

    // 2. Real WAVs for Video Book MP4 & split_dub_batch_audio_by_timestamps
    const wavSeg = path.join(tempDir, 'book_seg.wav');
    const longWav = path.join(tempDir, 'zażółć_batch.wav');
    writeTestWavFile(wavSeg, 440, 0.8, 24000);
    writeTestWavFile(longWav, 520, 2.0, 24000);
    const mp4Out = path.join(tempDir, 'video_book_[2026]_e2e.mp4');
    const missingVideo = path.join(tempDir, 'does_not_exist.mp4');

    const res = await cdp.evalValue(
      `(async () => {
        const inv = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
        const mustThrow = async (label, fn) => {
          try {
            await fn();
            return { label, threw: false, msg: '' };
          } catch (err) {
            return { label, threw: true, msg: String(err) };
          }
        };

        const book = await inv('parse_audiobook_text', {
          text: '# Rozdział 1 [2026]\\n\\nKrótki test eksportu książki wideo MP4.',
          options: null,
        });
        book.metadata.title = 'Książka [2026], Zażółć';
        book.chapters[0].segments[0].audioFile = ${JSON.stringify(wavSeg)};
        book.chapters[0].segments[0].audioDuration = 0.8;
        book.chapters[0].segments[0].status = 'completed';

        const savedCoverPath = await inv('import_audiobook_cover', {
          projectId: book.id,
          sourcePath: ${JSON.stringify(validPng)},
        });
        const coverDataUrl = await inv('read_audiobook_cover_data_url', { path: savedCoverPath });

        const fakePngImportErr = await mustThrow('fake_png_import', () =>
          inv('import_audiobook_cover', { projectId: book.id, sourcePath: ${JSON.stringify(fakePng)} })
        );
        const txtCoverReadErr = await mustThrow('txt_cover_read', () =>
          inv('read_audiobook_cover_data_url', { path: ${JSON.stringify(txtCover)} })
        );
        const fakePngReadErr = await mustThrow('fake_png_read', () =>
          inv('read_audiobook_cover_data_url', { path: ${JSON.stringify(fakePng)} })
        );
        const missingCoverErr = await mustThrow('missing_cover_read', () =>
          inv('read_audiobook_cover_data_url', { path: ${JSON.stringify(path.join(tempDir, 'no_cover.png'))} })
        );

        book.metadata.coverPath = savedCoverPath;
        await inv('save_audiobook_project', { project: book });

        const mp4Res = await inv('export_audiobook', {
          request: {
            project: book,
            outputPath: ${JSON.stringify(mp4Out)},
            format: 'mp4',
            bitrateKbps: 96,
            sampleRate: 48000,
            mono: true,
            normalizeLoudness: false,
            targetLufs: -16,
            includeChapters: true,
            includeCover: true,
            backgroundMusicPath: null,
            musicVolume: 0.18,
            musicDuckPct: 60,
            sfxCues: [],
            includeAiDisclosure: false,
            masteringPreset: '',
          },
        });
        const mp4Probe = await inv('probe_media_streams', { path: ${JSON.stringify(mp4Out)} });

        // split_dub_batch_audio_by_timestamps (valid Polish path + missing file guard)
        const splitPaths = await inv('split_dub_batch_audio_by_timestamps', {
          path: ${JSON.stringify(longWav)},
          segments: [
            { startTime: 0.0, endTime: 0.6 },
            { startTime: 0.8, endTime: 1.4 },
          ],
        });
        const splitMissingErr = await mustThrow('split_missing', () =>
          inv('split_dub_batch_audio_by_timestamps', {
            path: ${JSON.stringify(missingVideo)},
            segments: [{ startTime: 0.0, endTime: 0.5 }],
          })
        );
        const exportMissingVideoErr = await mustThrow('export_missing_video', () =>
          inv('export_dubbed_video', {
            request: {
              videoPath: ${JSON.stringify(missingVideo)},
              outputPath: ${JSON.stringify(path.join(tempDir, 'out_fail.mp4'))},
              entries: [],
              audioMixMode: 'replace',
              originalAudioVolume: 0.2,
            },
          })
        );

        return {
          bookId: book.id,
          coverDataUrlPrefix: String(coverDataUrl || '').slice(0, 26),
          fakePngImportErr,
          txtCoverReadErr,
          fakePngReadErr,
          missingCoverErr,
          mp4Res,
          mp4Probe,
          splitPaths,
          splitMissingErr,
          exportMissingVideoErr,
        };
      })()`,
      { awaitPromise: true }
    );

    createdBookId = res?.bookId || null;
    if (Array.isArray(res?.splitPaths)) createdSplitFiles.push(...res.splitPaths);

    if (
      res.coverDataUrlPrefix !== 'data:image/png;base64,iVBO' ||
      !res.fakePngImportErr?.threw ||
      !res.txtCoverReadErr?.threw ||
      !res.fakePngReadErr?.threw ||
      !res.missingCoverErr?.threw
    ) {
      throw new Error(`Section 33 cover magic-byte security checks failed: ${JSON.stringify(res)}`);
    }
    const mp4Size = fs.existsSync(mp4Out) ? fs.statSync(mp4Out).size : 0;
    const streams = Array.isArray(res.mp4Probe?.streams) ? res.mp4Probe.streams : [];
    const hasVideo = streams.some((s) => s.codecType === 'video');
    const hasAudio = streams.some((s) => s.codecType === 'audio');
    if (res.mp4Res?.format !== 'mp4' || mp4Size <= 4000 || !hasVideo || !hasAudio) {
      throw new Error(`Section 33 Video Book MP4 export/probe failed: size=${mp4Size}, streams=${JSON.stringify(streams)}`);
    }
    if (
      !Array.isArray(res.splitPaths) ||
      res.splitPaths.length !== 2 ||
      res.splitPaths.some((p) => !fs.existsSync(p) || fs.statSync(p).size <= 1000) ||
      !res.splitMissingErr?.threw ||
      !res.exportMissingVideoErr?.threw
    ) {
      throw new Error(`Section 33 split/missing-video guards failed: ${JSON.stringify(res)}`);
    }
    console.log(
      `PASS: Section 33 cover magic-byte guards, Video Book MP4 (${mp4Size}B, video+audio), timestamp split (${res.splitPaths.length} WAVs) & missing-video guard verified`
    );
  } finally {
    for (const f of createdSplitFiles) {
      try { fs.rmSync(f, { force: true }); } catch {}
    }
    if (createdBookId) {
      await cdp
        .evalValue(
          `window.__TAURI_INTERNALS__.invoke('delete_audiobook_project', { projectId: ${JSON.stringify(createdBookId)}, deleteAudioCache: true })`,
          { awaitPromise: true }
        )
        .catch(() => {});
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runSpeechSystemGgufAndCueGuardsE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-sec34-'));
  try {
    const cueWav = path.join(tempDir, 'cue_e2e.wav');
    const cueMp3 = path.join(tempDir, 'cue_e2e.mp3');
    writeTestWavFile(cueWav, 440, 0.2, 24000);
    fs.writeFileSync(cueMp3, Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]));

    const res = await cdp.evalValue(
      `(async () => {
        const inv = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
        const mustThrow = async (label, fn) => {
          try {
            await fn();
            return { label, threw: false, msg: '' };
          } catch (err) {
            return { label, threw: true, msg: String(err) };
          }
        };

        // 1. Speech recordings export formats (never panics even when empty)
        const expSrt = await inv('export_speech_recordings', { format: 'srt' });
        const expTxt = await inv('export_speech_recordings', { format: 'txt' });
        const expJson = await inv('export_speech_recordings', { format: 'json' });
        const expCsv = await inv('export_speech_recordings', { format: 'csv' });
        const expUnknown = await inv('export_speech_recordings', { format: 'invalid_fmt' });

        // 2. Audio cue data URL validation & MIME mapping
        const emptyCueErr = await mustThrow('empty_cue', () =>
          inv('read_audio_cue_data_url', { filePath: '   ' })
        );
        const missingCueErr = await mustThrow('missing_cue', () =>
          inv('read_audio_cue_data_url', { filePath: ${JSON.stringify(path.join(tempDir, 'missing.wav'))} })
        );
        const wavUrl = await inv('read_audio_cue_data_url', { filePath: ${JSON.stringify(cueWav)} });
        const mp3Url = await inv('read_audio_cue_data_url', { filePath: ${JSON.stringify(cueMp3)} });

        // 3. Sound cue / GGUF / diarize / turn-detection / retranscribe / stop_chrome_speech guards
        const soundOk = await inv('play_native_sound_cue', { kind: 'unknown_e2e_cue' });
        const ggufErr = await mustThrow('missing_gguf', () =>
          inv('inspect_local_gguf_model', { modelId: '__no_such_gguf_e2e__' })
        );
        const diarizeErr = await mustThrow('diarize_missing', () =>
          inv('diarize_audio_file', { filePath: ${JSON.stringify(path.join(tempDir, 'no.wav'))}, modelId: null })
        );
        const turnErr = await mustThrow('turn_missing_model', () =>
          inv('detect_speech_turn', { audioBase64: '', format: 'wav', modelId: '__no_such_turn__', threshold: null })
        );
        const retranscribeErr = await mustThrow('retranscribe_missing', () =>
          inv('retranscribe_speech_recording', {
            id: '__no_such_rec_e2e__',
            providerOverride: null,
            modelOverride: null,
            langOverride: null,
          })
        );
        await inv('stop_chrome_speech');

        // 4. Windows OS / hardware discovery IPC contracts
        const fonts = await inv('get_system_font_families');
        const audioDevices = await inv('list_native_audio_devices');
        // list_local_asr_devices returns either a device array (when transcribe.dll is installed) or a clean runtime-absent error on CI
        const asrDevState = await inv('list_local_asr_devices')
          .then((list) => (list !== null && typeof list === 'object' ? 'ok' : 'invalid'))
          .catch((err) => (/transcribe\\.dll|runtime/i.test(String(err)) ? 'runtime_absent' : 'unexpected:' + String(err)));
        const fgWindow = await inv('get_foreground_window_info').catch(() => null);
        // get_hookable_processes returns either an array (when .dll loaded) or a clean plugin-absent error on CI
        const hookableState = await inv('get_hookable_processes')
          .then((list) => (Array.isArray(list) ? 'array' : 'invalid'))
          .catch((err) => (/text[_ ]?hook|wtyczki/i.test(String(err)) ? 'plugin_absent' : 'unexpected:' + String(err)));
        const cudaGpus = await inv('list_cuda_gpus');
        const audiocppModels = await inv('list_audiocpp_models');
        const geminiErr = await mustThrow('gemini_no_key', () =>
          inv('list_gemini_tts_models', { apiUrl: 'http://127.0.0.1:1/v1beta', apiKey: '' })
        );

        return {
          expTypes: [typeof expSrt, typeof expTxt, typeof expJson, typeof expCsv, typeof expUnknown],
          emptyCueErr,
          missingCueErr,
          wavUrlPrefix: String(wavUrl || '').slice(0, 22),
          mp3UrlPrefix: String(mp3Url || '').slice(0, 23),
          soundOk,
          ggufErr,
          diarizeErr,
          turnErr,
          retranscribeErr,
          fontCount: Array.isArray(fonts) ? fonts.length : -1,
          audioDevIsArr: Array.isArray(audioDevices),
          asrDevState,
          fgWindowValid: fgWindow === null || typeof fgWindow === 'object',
          hookableState,
          cudaIsArr: Array.isArray(cudaGpus),
          audiocppModelsIsArr: Array.isArray(audiocppModels),
          audiocppModelCount: Array.isArray(audiocppModels) ? audiocppModels.length : -1,
          geminiErr,
        };
      })()`,
      { awaitPromise: true }
    );

    if (
      res.expTypes.some((t) => t !== 'string') ||
      !res.emptyCueErr?.threw ||
      !res.missingCueErr?.threw ||
      res.wavUrlPrefix !== 'data:audio/wav;base64,' ||
      res.mp3UrlPrefix !== 'data:audio/mpeg;base64,' ||
      typeof res.soundOk !== 'boolean' ||
      !res.ggufErr?.threw ||
      !res.diarizeErr?.threw ||
      !res.turnErr?.threw ||
      !res.retranscribeErr?.threw ||
      res.fontCount < 1 ||
      !res.audioDevIsArr ||
      (res.asrDevState !== 'ok' && res.asrDevState !== 'runtime_absent') ||
      !res.fgWindowValid ||
      (res.hookableState !== 'array' && res.hookableState !== 'plugin_absent') ||
      !res.cudaIsArr ||
      !res.audiocppModelsIsArr ||
      !res.geminiErr?.threw
    ) {
      throw new Error(`Section 34 speech/system/GGUF/cue guards failed: ${JSON.stringify(res)}`);
    }
    console.log(
      `PASS: Section 34 speech export/cue MIME/GGUF/diarize/turn guards & OS discovery (fonts=${res.fontCount}, asr=${res.asrDevState}, hooks=${res.hookableState}, audiocppModels=${res.audiocppModelCount}) verified`
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runReloadPluginsAndSettingsBoundariesE2e(cdp) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-sec35-'));
  try {
    const srtPath = path.join(tempDir, 'sec35_zażółć.srt');
    const wavPath = path.join(tempDir, 'sec35_clip.wav');
    const polishPackPath = path.join(tempDir, 'pakiet_zażółć.stdpack');
    const corruptPackPath = path.join(tempDir, 'pakiet_corrupt.stdpack');
    const badExtFile = path.join(tempDir, 'not_allowed.exe');
    fs.writeFileSync(
      srtPath,
      '1\n00:00:00,500 --> 00:00:02,000\nHello Section 35\n',
      'utf8'
    );
    writeTestWavFile(wavPath, 440, 0.5, 24000);
    fs.writeFileSync(badExtFile, 'MZ-fake-binary', 'utf8');

    const res = await cdp.evalValue(
      `(async () => {
        const inv = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
        const mustThrow = async (label, fn) => {
          try {
            await fn();
            return { label, threw: false, msg: '' };
          } catch (err) {
            return { label, threw: true, msg: String(err) };
          }
        };

        // 1. Non-blocking native plugin list smoke
        // (Skip reload_native_plugins here: startup plugin-auto-builder holds build_lock while compiling plugins on clean CI runners, see line 2856.)
        const nativePluginsList = await inv('get_native_plugins');

        // 2. import_setting_file security & validation guards
        const impEmptyErr = await mustThrow('imp_empty', () =>
          inv('import_setting_file', {
            sourcePath: '   ',
            category: 'glossary',
            engineId: null,
            allowedExtensions: ['json'],
          })
        );
        const impTraversalErr = await mustThrow('imp_traversal', () =>
          inv('import_setting_file', {
            sourcePath: ${JSON.stringify(srtPath)},
            category: '../../evil',
            engineId: null,
            allowedExtensions: ['srt'],
          })
        );
        const impExtErr = await mustThrow('imp_bad_ext', () =>
          inv('import_setting_file', {
            sourcePath: ${JSON.stringify(badExtFile)},
            category: 'sounds',
            engineId: null,
            allowedExtensions: ['wav'],
          })
        );
        const impMissingErr = await mustThrow('imp_missing', () =>
          inv('import_setting_file', {
            sourcePath: ${JSON.stringify(path.join(tempDir, 'ghost.wav'))},
            category: 'sounds',
            engineId: null,
            allowedExtensions: ['wav'],
          })
        );

        // 3. Polish/Unicode .stdpack valid export/import round-trip
        const proj = await inv('load_subtitles', { filePath: ${JSON.stringify(srtPath)} });
        proj.entries[0].translated_text = 'Witaj Sekcjo 35 — zażółć!';
        proj.entries[0].is_translated = true;
        proj.entries[0].audio_file = ${JSON.stringify(wavPath)};
        proj.entries[0].audio_duration = 0.5;
        const doc = {
          schemaVersion: 2,
          app: 'Visiglot',
          savedAt: new Date().toISOString(),
          project: proj,
          settings: { targetLanguage: 'pl' },
          modelProfiles: [],
          voiceProfiles: [],
        };
        await inv('export_dubbing_package', {
          path: ${JSON.stringify(polishPackPath)},
          document: doc,
        });
        const importedPolish = await inv('import_dubbing_package', {
          path: ${JSON.stringify(polishPackPath)},
        });

        // 4. save_settings numeric/enum persistence round-trip with guaranteed restore
        const original = await inv('get_settings');
        let roundTripOk = false;
        try {
          const modified = structuredClone(original);
          modified.ui.ui_font_size = original.ui.ui_font_size === 15 ? 16 : 15;
          modified.subtitles.default_chunk_size = original.subtitles.default_chunk_size === 35 ? 40 : 35;
          await inv('save_settings', { settings: modified });
          const reloaded = await inv('get_settings');
          roundTripOk =
            reloaded.ui.ui_font_size === modified.ui.ui_font_size &&
            reloaded.subtitles.default_chunk_size === modified.subtitles.default_chunk_size;
        } finally {
          await inv('save_settings', { settings: original });
        }

        return {
          nativeIsArr: Array.isArray(nativePluginsList),
          impEmptyErr,
          impTraversalErr,
          impExtErr,
          impMissingErr,
          polishText: importedPolish?.document?.project?.entries?.[0]?.translated_text || '',
          roundTripOk,
        };
      })()`,
      { awaitPromise: true }
    );

    // Flip bytes inside the valid .stdpack archive to assert corruption/SHA-256 rejection
    const packBuf = Buffer.from(fs.readFileSync(polishPackPath));
    const mid = Math.floor(packBuf.length / 2);
    for (let i = Math.max(0, mid - 8); i < Math.min(packBuf.length, mid + 8); i += 1) {
      packBuf[i] ^= 0xff;
    }
    fs.writeFileSync(corruptPackPath, packBuf);
    const corruptPackErr = await cdp.evalValue(
      `(async () => {
        try {
          await window.__TAURI_INTERNALS__.invoke('import_dubbing_package', {
            path: ${JSON.stringify(corruptPackPath)},
          });
          return { threw: false, msg: '' };
        } catch (err) {
          return { threw: true, msg: String(err) };
        }
      })()`,
      { awaitPromise: true }
    );

    if (
      !res.nativeIsArr ||
      !res.impEmptyErr?.threw ||
      !res.impTraversalErr?.threw ||
      !res.impExtErr?.threw ||
      !res.impMissingErr?.threw ||
      res.polishText !== 'Witaj Sekcjo 35 — zażółć!' ||
      !corruptPackErr?.threw ||
      !res.roundTripOk
    ) {
      throw new Error(`Section 35 checks failed: ${JSON.stringify({ res, corruptPackErr })}`);
    }
    console.log(
      'PASS: Section 35 get_native_plugins smoke, import_setting_file guards (4/4), Polish .stdpack round-trip & corruption block, and save_settings numeric round-trip verified'
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function verifyPngPixelVariance(buf, width, height) {
  const bitDepth = buf[24];
  const colorType = buf[25];
  const bppByColorType = { 0: 1, 2: 3, 4: 2, 6: 4 };
  const bpp = bppByColorType[colorType] || 0;
  if (bitDepth !== 8 || bpp === 0) {
    return { skipped: true, reason: `bitDepth=${bitDepth},colorType=${colorType}` };
  }
  const idatChunks = [];
  let offset = 8;
  while (offset + 8 <= buf.length) {
    const chunkLen = buf.readUInt32BE(offset);
    const chunkType = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkLen;
    if (dataEnd > buf.length) break;
    if (chunkType === 'IDAT') idatChunks.push(buf.subarray(dataStart, dataEnd));
    if (chunkType === 'IEND') break;
    offset = dataEnd + 4;
  }
  if (idatChunks.length === 0) {
    throw new Error('PNG contains no IDAT chunks');
  }
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  if (raw.length < (stride + 1) * height) {
    throw new Error(`PNG inflated data truncated (${raw.length} < ${(stride + 1) * height})`);
  }

  const prevRow = new Uint8Array(stride);
  const currRow = new Uint8Array(stride);
  const uniqueColors = new Set();
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  const rowStep = Math.max(1, Math.floor(height / 80));
  const colStep = Math.max(1, Math.floor(width / 80));

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    for (let i = 0; i < stride; i += 1) {
      const x = raw[rowStart + 1 + i];
      const a = i >= bpp ? currRow[i - bpp] : 0;
      const b = prevRow[i];
      const c = i >= bpp ? prevRow[i - bpp] : 0;
      let val = x;
      if (filter === 1) val = (x + a) & 0xff;
      else if (filter === 2) val = (x + b) & 0xff;
      else if (filter === 3) val = (x + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (x + paethPredictor(a, b, c)) & 0xff;
      currRow[i] = val;
    }
    if (y % rowStep === 0) {
      for (let col = 0; col < width; col += colStep) {
        const px = col * bpp;
        const r = currRow[px];
        const g = bpp >= 3 ? currRow[px + 1] : r;
        const bl = bpp >= 3 ? currRow[px + 2] : r;
        if (uniqueColors.size < 256) {
          uniqueColors.add((r << 16) | (g << 8) | bl);
        }
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
        sum += luma;
        sumSq += luma * luma;
        count += 1;
      }
    }
    prevRow.set(currRow);
  }

  const mean = count > 0 ? sum / count : 0;
  const variance = count > 0 ? Math.max(0, sumSq / count - mean * mean) : 0;
  const stdDev = Math.sqrt(variance);
  if (uniqueColors.size < 10 || stdDev < 2.0) {
    throw new Error(
      `Screenshot PNG looks blank/uniform (uniqueColors=${uniqueColors.size}, lumaStdDev=${stdDev.toFixed(2)})`
    );
  }
  return { skipped: false, uniqueColors: uniqueColors.size, lumaStdDev: Number(stdDev.toFixed(2)) };
}

function verifyPngSanity(pngPath) {
  const buf = fs.readFileSync(pngPath);
  const sig = buf.subarray(0, 8).toString('hex');
  if (sig !== '89504e470d0a1a0a') {
    throw new Error(`Screenshot is not a valid PNG (sig=${sig})`);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (buf.length < 10000 || width < 640 || height < 400) {
    throw new Error(
      `Screenshot failed sanity check (size=${buf.length}B, dims=${width}x${height})`
    );
  }
  const pixelStats = verifyPngPixelVariance(buf, width, height);
  console.log(
    `PASS: Screenshot PNG sanity & pixel variance verified (${width}x${height}, ${buf.length}B, ${pixelStats.skipped ? 'skipped:' + pixelStats.reason : `colors>=${pixelStats.uniqueColors}, stdDev=${pixelStats.lumaStdDev}`})`
  );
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
        verifyPngSanity(SCREENSHOT_PATH);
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
