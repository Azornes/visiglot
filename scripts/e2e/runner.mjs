#!/usr/bin/env node
/**
 * Shared Playwright CLI runner and helpers for Visiglot modular E2E specs.
 * Zero extra dependencies — reuses the hash-pinned `@playwright/cli` package.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const activeSessions = new Set();

function resolvePlaywrightCliRunner() {
  if (process.platform !== 'win32') {
    return { cmd: 'playwright-cli', prefixArgs: [] };
  }
  try {
    const out = execFileSync('where.exe', ['playwright-cli'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    for (const line of out.split(/\r?\n/)) {
      const candidate = path.join(
        path.dirname(line.trim()),
        'node_modules',
        '@playwright',
        'cli',
        'playwright-cli.js'
      );
      if (fs.existsSync(candidate)) {
        return { cmd: process.execPath, prefixArgs: [candidate] };
      }
    }
  } catch {}
  try {
    const globalRoot = execFileSync('npm', ['root', '-g'], {
      encoding: 'utf8',
      shell: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const candidate = path.join(globalRoot, '@playwright', 'cli', 'playwright-cli.js');
    if (fs.existsSync(candidate)) {
      return { cmd: process.execPath, prefixArgs: [candidate] };
    }
  } catch {}
  return { cmd: 'playwright-cli', prefixArgs: [] };
}

const PW_RUNNER = resolvePlaywrightCliRunner();

export function pw(session, args, { allowFail = false } = {}) {
  try {
    return execFileSync(PW_RUNNER.cmd, [...PW_RUNNER.prefixArgs, `-s=${session}`, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 180000,
    });
  } catch (err) {
    if (allowFail) return '';
    const stdout = err.stdout ? String(err.stdout) : '';
    const stderr = err.stderr ? String(err.stderr) : '';
    const detail = stdout || stderr || err.message || '';
    throw new Error(`playwright-cli ${args.join(' ')} failed:\n${detail}`.trim());
  }
}

export function closeAllActiveSessions() {
  for (const session of [...activeSessions]) {
    pw(session, ['close'], { allowFail: true });
    activeSessions.delete(session);
  }
}

export function loadAppVersions() {
  const tauriConf = JSON.parse(fs.readFileSync(path.resolve('src-tauri/tauri.conf.json'), 'utf8'));
  const sharedUiPkg = JSON.parse(fs.readFileSync(path.resolve('src/shared-ui/package.json'), 'utf8'));
  return {
    appVersion: tauriConf.version,
    sharedUiVersion: sharedUiPkg.version,
    sharedUiUpdateVersion: bumpPatchVersion(sharedUiPkg.version),
  };
}

export function loadProductionCsp() {
  const tauriConf = JSON.parse(fs.readFileSync(path.resolve('src-tauri/tauri.conf.json'), 'utf8'));
  const csp = tauriConf?.app?.security?.csp;
  if (typeof csp !== 'string' || !csp.trim()) {
    throw new Error('Expected non-empty app.security.csp in src-tauri/tauri.conf.json');
  }
  return csp.trim();
}

export function bumpPatchVersion(version) {
  const parts = String(version || '0.0.0').split('.').map((n) => Number.parseInt(n, 10));
  const major = Number.isFinite(parts[0]) ? parts[0] : 0;
  const minor = Number.isFinite(parts[1]) ? parts[1] : 0;
  const patch = Number.isFinite(parts[2]) ? parts[2] : 0;
  return `${major}.${minor}.${patch + 1}`;
}

export const TINY_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

export const DEFAULT_HISTORY_SEED = [
  {
    id: 'e2e-hist-1',
    timestamp: null,
    source_text: 'Ancient Dragon Shrine Gate',
    translated_text: 'Brama Starożytnej Świątyni Smoka',
    provider: 'GoogleFree',
    source_lang: 'en',
    target_lang: 'pl',
    is_favorite: false,
  },
  {
    id: 'e2e-hist-2',
    timestamp: null,
    source_text: 'Critical Strike Damage +45%',
    translated_text: 'Obrażenia Krytyczne +45%',
    provider: 'DeepL',
    source_lang: 'en',
    target_lang: 'pl',
    is_favorite: false,
  },
  {
    id: 'e2e-hist-3',
    timestamp: null,
    source_text: 'Press E to interact with merchant',
    translated_text: 'Naciśnij E, aby porozmawiać z kupcem',
    provider: 'BingFree',
    source_lang: 'en',
    target_lang: 'pl',
    is_favorite: false,
  },
];

/**
 * Generates shared browser setup code placed inside `async (page) => { ... }`.
 * Gives every spec isolated error/CSP/perf collectors and deterministic EN localStorage seeding.
 */
export function buildPreamble({
  seedHistory = false,
  skipInitialSeed = false,
  ignoreConsolePatterns = ['WebSocket'],
  cspHeader = null,
} = {}) {
  return `
    const consoleErrors = [];
    const pageErrors = [];
    const uiPerfLogs = [];
    const ignoreConsolePatterns = ${JSON.stringify(ignoreConsolePatterns)};
    page.setDefaultTimeout(15000);
    page.on('console', (msg) => {
      const text = msg.text();
      if (text.includes('[UI-Perf]')) uiPerfLogs.push(text);
      if (msg.type() === 'error') {
        const ignored = ignoreConsolePatterns.some((p) => text.includes(p));
        if (!ignored) consoleErrors.push(text);
      }
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    await page.addInitScript(() => {
      window.__E2E_CSP_VIOLATIONS__ = [];
      window.addEventListener('securitypolicyviolation', (ev) => {
        window.__E2E_CSP_VIOLATIONS__.push({
          violatedDirective: ev.violatedDirective,
          effectiveDirective: ev.effectiveDirective,
          blockedURI: ev.blockedURI,
          sourceFile: ev.sourceFile,
          lineNumber: ev.lineNumber,
        });
      });
    });

    ${
      cspHeader
        ? `
    const __e2eCsp = ${JSON.stringify(cspHeader)};
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() === 'document') {
        const response = await route.fetch();
        const headers = { ...response.headers(), 'content-security-policy': __e2eCsp };
        await route.fulfill({ response, headers });
        return;
      }
      await route.continue();
    });`
        : ''
    }

    const steps = [];
    const assert = (cond, msg) => {
      if (!cond) throw new Error('E2E ASSERTION FAILED: ' + msg);
    };

    try {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    } catch {}

    const seedEnState = async (withHistory) => {
      const historyItems = ${JSON.stringify(DEFAULT_HISTORY_SEED)};
      await page.evaluate(({ shouldSeedHistory, items }) => {
        localStorage.clear();
        localStorage.setItem('i18nextLng', 'en');
        localStorage.setItem('visiglot_locale', 'en');
        localStorage.setItem('ocr_active_tab', 'ocr');
        if (shouldSeedHistory) {
          const nowIso = new Date().toISOString();
          localStorage.setItem(
            'visiglot_history',
            JSON.stringify(items.map((item) => ({ ...item, timestamp: nowIso })))
          );
        }
      }, { shouldSeedHistory: withHistory, items: historyItems });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('aside').first().waitFor({ state: 'visible', timeout: 10000 });
    };

    const assertNoRuntimeErrors = async () => {
      const cspViolations = await page.evaluate(() =>
        Array.isArray(window.__E2E_CSP_VIOLATIONS__) ? window.__E2E_CSP_VIOLATIONS__ : []
      );
      assert(cspViolations.length === 0, 'CSP violations detected: ' + JSON.stringify(cspViolations));
      assert(consoleErrors.length === 0, 'Console errors detected: ' + consoleErrors.join(' | '));
      assert(pageErrors.length === 0, 'Uncaught page errors detected: ' + pageErrors.join(' | '));
      assert(uiPerfLogs.length === 0, 'Unexpected [UI-Perf] debug spam: ' + uiPerfLogs.join(' | '));
    };

    ${skipInitialSeed ? '' : `await seedEnState(${Boolean(seedHistory)});`}
  `;
}

export async function runPlaywrightSpec({
  name,
  baseUrl,
  body,
  preambleOptions = {},
  screenshotPath = '',
}) {
  const session = `visiglot-e2e-${name}-${process.pid}`;
  activeSessions.add(session);
  const startedAt = Date.now();
  const tmpCodePath = path.join(os.tmpdir(), `visiglot-e2e-${name}-${process.pid}.js`);
  const runCode = `async (page) => {
    ${buildPreamble(preambleOptions)}
    ${body}
    await assertNoRuntimeErrors();
    return { ok: true, spec: ${JSON.stringify(name)}, steps };
  }`;

  try {
    pw(session, ['open', baseUrl]);
    pw(session, ['resize', '1440', '900']);
    fs.writeFileSync(tmpCodePath, runCode, 'utf8');
    const rawOut = pw(session, ['run-code', `--filename=${tmpCodePath}`]);
    if (screenshotPath) {
      pw(session, ['screenshot', `--filename=${screenshotPath}`]);
    }
    const durationMs = Date.now() - startedAt;
    return { name, ok: true, durationMs, output: rawOut.trim() };
  } finally {
    try {
      fs.unlinkSync(tmpCodePath);
    } catch {}
    pw(session, ['close'], { allowFail: true });
    activeSessions.delete(session);
  }
}
