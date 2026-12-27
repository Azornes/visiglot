#!/usr/bin/env node
/**
 * Real Windows Desktop E2E Smoke Test (Tauri 2 + WebView2 via tauri-driver).
 *
 * Zero extra npm dependencies — speaks the W3C WebDriver HTTP protocol directly
 * to `tauri-driver` (default `http://127.0.0.1:4444`).
 *
 * Usage:
 *   node scripts/e2e-desktop-smoke.mjs
 *   node scripts/e2e-desktop-smoke.mjs --exe=target/release/visiglot.exe
 *
 * Env:
 *   E2E_TAURI_EXE          Optional path to compiled Visiglot executable
 *   E2E_SCREENSHOT_PATH    Optional output PNG path for final WebDriver screenshot
 *   MSEDGEDRIVER_PATH      Optional path to msedgedriver.exe (passed via --native-driver)
 *   TAURI_DRIVER_PORT      Optional WebDriver port (default 4444)
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const DRIVER_PORT = Number(process.env.TAURI_DRIVER_PORT || 4444);
const NATIVE_PORT = DRIVER_PORT + 1;
const DRIVER_URL = `http://127.0.0.1:${DRIVER_PORT}`;
const SCREENSHOT_PATH = process.env.E2E_SCREENSHOT_PATH || '';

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

async function waitForDriver(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${DRIVER_URL}/status`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`tauri-driver did not become ready on ${DRIVER_URL} within ${timeoutMs}ms`);
}

async function wd(method, endpoint, body) {
  const res = await fetch(`${DRIVER_URL}${endpoint}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.value?.error) {
    const msg = json?.value?.message || json?.value?.error || `HTTP ${res.status}`;
    throw new Error(`WebDriver ${method} ${endpoint} failed: ${msg}`);
  }
  return json.value;
}

async function main() {
  const exePath = resolveAppExecutable(process.argv.slice(2));
  const expectedVersion = JSON.parse(
    fs.readFileSync(path.resolve('src-tauri/tauri.conf.json'), 'utf8')
  ).version;

  const driverArgs = ['--port', String(DRIVER_PORT), '--native-port', String(NATIVE_PORT)];
  if (process.env.MSEDGEDRIVER_PATH) {
    driverArgs.push('--native-driver', path.resolve(process.env.MSEDGEDRIVER_PATH));
  }

  console.log(`🚀 Visiglot Desktop Smoke Test`);
  console.log(`   Binary: ${exePath}`);
  console.log(`   Expected version: ${expectedVersion}`);
  console.log(`   Driver: tauri-driver ${driverArgs.join(' ')}`);

  const logChunks = [];
  const driver = spawn('tauri-driver', driverArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
  driver.stdout.on('data', (chunk) => logChunks.push(String(chunk)));
  driver.stderr.on('data', (chunk) => logChunks.push(String(chunk)));

  let sessionId = null;
  try {
    await waitForDriver();

    const session = await wd('POST', '/session', {
      capabilities: {
        alwaysMatch: {
          'tauri:options': {
            application: exePath,
          },
        },
      },
    });
    sessionId = session.sessionId;
    if (!sessionId) {
      throw new Error('WebDriver session creation returned no sessionId');
    }

    await wd('POST', `/session/${sessionId}/timeouts`, { script: 30000 });

    // Wait for AppShell sidebar inside real WebView2 runtime
    const deadline = Date.now() + 30000;
    let bootMetrics = null;
    while (Date.now() < deadline) {
      bootMetrics = await wd('POST', `/session/${sessionId}/execute/sync`, {
        script: `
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
        `,
        args: [],
      });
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
    console.log('PASS: Real WebView2 AppShell rendered (non-polyfill, strict CSP, >= 5 nav buttons)');

    // Execute real Rust IPC commands directly inside WebView2
    const ipcResult = await wd('POST', `/session/${sessionId}/execute/async`, {
      script: `
        const done = arguments[arguments.length - 1];
        (async () => {
          try {
            const diagnostics = await window.__TAURI_INTERNALS__.invoke('get_system_diagnostics');
            const settings = await window.__TAURI_INTERNALS__.invoke('get_settings');
            done({ ok: true, diagnostics, hasSettings: Boolean(settings && settings.ui && settings.translation) });
          } catch (err) {
            done({ ok: false, error: String(err) });
          }
        })();
      `,
      args: [],
    });

    if (!ipcResult?.ok) {
      throw new Error(`Real Rust IPC check failed: ${ipcResult?.error}`);
    }
    if (ipcResult.diagnostics?.os !== 'windows') {
      throw new Error(`Expected diagnostics.os === 'windows', got: ${JSON.stringify(ipcResult.diagnostics)}`);
    }
    if (ipcResult.diagnostics?.app_version !== expectedVersion) {
      throw new Error(
        `Expected diagnostics.app_version === '${expectedVersion}', got '${ipcResult.diagnostics?.app_version}'`
      );
    }
    if (!ipcResult.hasSettings) {
      throw new Error('get_settings IPC did not return expected AppSettings shape');
    }
    console.log(
      `PASS: Real Rust IPC verified (os=${ipcResult.diagnostics.os}, app_version=${ipcResult.diagnostics.app_version})`
    );

    if (SCREENSHOT_PATH) {
      const b64 = await wd('GET', `/session/${sessionId}/screenshot`);
      fs.writeFileSync(SCREENSHOT_PATH, Buffer.from(b64, 'base64'));
      console.log(`📸 Saved desktop E2E screenshot to ${SCREENSHOT_PATH}`);
    }

    console.log('✅ Visiglot Windows Desktop Smoke Test PASSED.');
  } finally {
    if (sessionId) {
      await fetch(`${DRIVER_URL}/session/${sessionId}`, { method: 'DELETE' }).catch(() => {});
    }
    try {
      driver.kill();
    } catch {}
    if (process.env.E2E_DRIVER_LOG_PATH) {
      try {
        fs.writeFileSync(process.env.E2E_DRIVER_LOG_PATH, logChunks.join(''), 'utf8');
      } catch {}
    }
  }
}

main().catch((err) => {
  console.error('❌ Visiglot Windows Desktop Smoke Test FAILED:\n', err.message || err);
  process.exit(1);
});
