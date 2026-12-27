#!/usr/bin/env node
/**
 * Real Windows Desktop E2E Smoke Test (Tauri 2 + WebView2 via CDP).
 *
 * Launches the compiled `visiglot.exe`, attaches over the Chrome DevTools Protocol
 * (`http://127.0.0.1:<CDP_PORT>/json/list` + Node 22 built-in `WebSocket`), and
 * verifies:
 *   - Real WebView2 AppShell boot (non-polyfill, window.__TAURI_INTERNALS__ present)
 *   - Strict CSP hygiene (0 inline <script> blocks)
 *   - Real Rust IPC round-trips (`get_system_diagnostics`, `get_settings`, plugins)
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
 */

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const CDP_PORT = Number(process.env.E2E_CDP_PORT || 9222);
const CDP_URL = `http://127.0.0.1:${CDP_PORT}`;
const SCREENSHOT_PATH = process.env.E2E_SCREENSHOT_PATH || '';
const APP_LOG_PATH = process.env.E2E_APP_LOG_PATH || '';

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

async function waitForMainCdpTarget(appProcess, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = '';
  while (Date.now() < deadline) {
    if (appProcess.exitCode !== null) {
      throw new Error(`visiglot.exe exited early with code ${appProcess.exitCode}`);
    }
    try {
      const res = await fetch(`${CDP_URL}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        const mainTarget = Array.isArray(targets)
          ? targets.find(
              (t) =>
                t &&
                t.type === 'page' &&
                typeof t.webSocketDebuggerUrl === 'string' &&
                typeof t.url === 'string' &&
                !t.url.includes('?window=')
            )
          : null;
        if (mainTarget) return mainTarget;
        lastError = `CDP alive but main page target not ready yet (targets=${Array.isArray(targets) ? targets.length : 0})`;
      } else {
        lastError = `HTTP ${res.status} from ${CDP_URL}/json/list`;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for WebView2 CDP main target on ${CDP_URL}: ${lastError}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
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

async function main() {
  const exePath = resolveAppExecutable(process.argv.slice(2));
  const expectedVersion = JSON.parse(
    fs.readFileSync(path.resolve('src-tauri/tauri.conf.json'), 'utf8')
  ).version;

  console.log(`🚀 Visiglot Desktop Smoke Test (WebView2 CDP)`);
  console.log(`   Binary: ${exePath}`);
  console.log(`   Expected version: ${expectedVersion}`);
  console.log(`   CDP endpoint: ${CDP_URL}`);

  const appLogs = [];
  const existingArgs = (process.env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS || '').trim();
  const cdpFlag = `--remote-debugging-port=${CDP_PORT}`;
  const mergedArgs = existingArgs.includes('--remote-debugging-port')
    ? existingArgs
    : `${cdpFlag} ${existingArgs}`.trim();

  const appProcess = spawn(exePath, [], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: mergedArgs,
    },
  });
  appProcess.stdout.on('data', (chunk) => appLogs.push(String(chunk)));
  appProcess.stderr.on('data', (chunk) => appLogs.push(String(chunk)));

  let cdp = null;
  try {
    const mainTarget = await waitForMainCdpTarget(appProcess);
    console.log(`PASS: Connected to WebView2 target (${mainTarget.url})`);

    cdp = new CdpClient(mainTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    const deadline = Date.now() + 30000;
    let bootMetrics = null;
    while (Date.now() < deadline) {
      if (appProcess.exitCode !== null) {
        throw new Error(`visiglot.exe exited during boot with code ${appProcess.exitCode}`);
      }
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
      throw new Error(`Expected 0 inline scripts under strict CSP, found ${bootMetrics.inlineScripts}`);
    }
    if (bootMetrics.navButtons < 5) {
      throw new Error(`Expected >= 5 sidebar nav buttons, found ${bootMetrics.navButtons}`);
    }
    console.log(
      `PASS: Real WebView2 AppShell rendered (non-polyfill, strict CSP, ${bootMetrics.navButtons} nav buttons, main=${Math.round(bootMetrics.mainWidth)}x${Math.round(bootMetrics.mainHeight)})`
    );

    const ipcResult = await cdp.evalValue(
      `(async () => {
        const diagnostics = await window.__TAURI_INTERNALS__.invoke('get_system_diagnostics');
        const settings = await window.__TAURI_INTERNALS__.invoke('get_settings');
        const translators = await window.__TAURI_INTERNALS__.invoke('get_dynamic_translators');
        return {
          diagnostics,
          hasSettings: Boolean(settings && settings.ui && settings.translation),
          translatorCount: Array.isArray(translators) ? translators.length : -1,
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
      `PASS: Real Rust IPC verified (os=${ipcResult.diagnostics.os}, app_version=${ipcResult.diagnostics.app_version}, dynamic_translators=${ipcResult.translatorCount})`
    );

    if (SCREENSHOT_PATH) {
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      if (shot?.data) {
        fs.writeFileSync(SCREENSHOT_PATH, Buffer.from(shot.data, 'base64'));
        console.log(`📸 Saved desktop E2E screenshot to ${SCREENSHOT_PATH}`);
      }
    }

    console.log('✅ Visiglot Windows Desktop Smoke Test PASSED.');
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
