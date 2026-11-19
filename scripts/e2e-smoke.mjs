#!/usr/bin/env node
/**
 * Visiglot Automated E2E UI Smoke Test (Chromium via playwright-cli)
 *
 * Usage:
 *   npm run test:e2e
 *   E2E_BASE_URL=http://localhost:3000 node scripts/e2e-smoke.mjs
 *
 * Requires a running dev/preview server at E2E_BASE_URL and `playwright-cli` on PATH.
 */

import { execFileSync } from 'node:child_process';
import process from 'node:process';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:3000';
const SESSION = `visiglot-e2e-${process.pid}`;
const KEEP_SCREENSHOT = process.env.E2E_SCREENSHOT_PATH || '';

function pw(args, { allowFail = false } = {}) {
  try {
    return execFileSync('playwright-cli', [`-s=${SESSION}`, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60000,
    });
  } catch (err) {
    if (allowFail) return '';
    const stdout = err.stdout ? String(err.stdout) : '';
    const stderr = err.stderr ? String(err.stderr) : '';
    throw new Error(
      `playwright-cli ${args.join(' ')} failed:\n${stdout}\n${stderr}`.trim()
    );
  }
}

function cleanup() {
  pw(['close'], { allowFail: true });
}

process.on('SIGINT', () => {
  cleanup();
  process.exit(130);
});
process.on('SIGTERM', () => {
  cleanup();
  process.exit(143);
});

async function main() {
  console.log(`🚀 Visiglot E2E Smoke Test against ${BASE_URL} (session: ${SESSION})`);

  try {
    pw(['open', BASE_URL]);
    pw(['resize', '1440', '900']);

    const runCode = `async (page) => {
      const consoleErrors = [];
      const pageErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const text = msg.text();
          if (!text.includes('WebSocket')) consoleErrors.push(text);
        }
      });
      page.on('pageerror', (err) => pageErrors.push(String(err)));

      const steps = [];
      const assert = (cond, msg) => {
        if (!cond) throw new Error('E2E ASSERTION FAILED: ' + msg);
      };

      // Force clean English locale for deterministic i18n smoke assertions
      await page.evaluate(() => {
        try {
          localStorage.setItem('i18nextLng', 'en');
          localStorage.removeItem('visiglot_benchmark_trend_history_v1');
        } catch {}
      });
      await page.reload({ waitUntil: 'domcontentloaded' });

      // Step 1: Boot & AppShell visible
      const aside = page.locator('aside').first();
      await aside.waitFor({ state: 'visible', timeout: 10000 });
      steps.push('PASS: AppShell booted and sidebar visible');

      // Step 2: Subtitles view & English i18n verification (no Polish leaks)
      const subsNav = page.locator('aside button').filter({ hasText: /Subtitles|Napisy/i }).first();
      await subsNav.click();
      await page.waitForTimeout(450);
      const subsText = await page.locator('main').innerText();
      assert(
        !subsText.includes('Nie wczytano żadnego pliku napisów'),
        'Subtitles view leaked Polish empty state string in EN locale'
      );
      steps.push('PASS: Subtitles view rendered cleanly without Polish i18n leaks');

      // Step 3: Benchmarks view + Snapshot Diff + Markdown + History & Trends
      const benchNav = page.locator('aside button').filter({ hasText: /Benchmarks|Benchmark/i }).first();
      await benchNav.click();
      await page.waitForTimeout(700);

      const diffBtn = page.locator('[data-testid="open-snapshot-diff-btn"]').first();
      await diffBtn.waitFor({ state: 'visible', timeout: 8000 });
      await diffBtn.click();
      await page.locator('[data-testid="snapshot-diff-modal-body"]').waitFor({ state: 'visible', timeout: 5000 });

      // Capture baseline & verify diff table
      await page.locator('[data-testid="snapshot-capture-baseline-btn"]').click();
      await page.locator('[data-testid="snapshot-diff-results"]').waitFor({ state: 'visible', timeout: 5000 });
      steps.push('PASS: Benchmarks Snapshot Diff baseline captured and delta table rendered');

      // Markdown Report tab
      await page.locator('[data-testid="snapshot-modal-tab-markdown"]').click();
      const mdPreview = await page.locator('[data-testid="snapshot-markdown-preview"]').innerText();
      assert(mdPreview.includes('# Visiglot'), 'Markdown report should include Visiglot header');
      steps.push('PASS: Markdown Report tab rendered valid report');

      // History & Trends tab + SVG Sparklines
      await page.locator('[data-testid="snapshot-modal-tab-trends"]').click();
      await page.locator('[data-testid="benchmark-trends-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="trends-run-label-input"]').fill('E2E Run #1');
      await page.locator('[data-testid="trends-save-run-btn"]').click();
      await page.locator('[data-testid="trends-runs-list"]').waitFor({ state: 'visible', timeout: 5000 });
      const svgCount = await page.locator('[data-testid="benchmark-trends-panel"] svg[role="img"]').count();
      assert(svgCount >= 4, 'Expected at least 4 SVG sparklines in History & Trends panel, found ' + svgCount);
      steps.push('PASS: History & Trends saved run and rendered ' + svgCount + ' SVG sparklines');

      // Close modal
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);

      // Step 4: Settings view + localized nav + Subtitles tab
      const settingsNav = page.locator('aside button').filter({ hasText: /Settings|Ustawienia/i }).last();
      await settingsNav.click();
      await page.waitForTimeout(600);
      const settingsNavText = await page.locator('main').innerText();
      assert(
        !settingsNavText.includes('Główne i Wygląd'),
        'Settings navigation leaked Polish group header in EN locale'
      );
      const subsSettingsTab = page.locator('main button:visible').filter({ hasText: /^Subtitles/i }).first();
      if (await subsSettingsTab.count()) {
        await subsSettingsTab.click();
        await page.waitForTimeout(350);
        const tabText = await page.locator('main').innerText();
        assert(
          !tabText.includes('Konfiguruj wielkość paczek'),
          'Subtitles settings tab leaked Polish description in EN locale'
        );
      }
      steps.push('PASS: Settings navigation and Subtitles tab localized cleanly in EN');

      // Step 5: Theme toggle round-trip
      const themeBtn = page.locator('aside button[title*="theme" i], aside button[title*="motyw" i], aside button[aria-label*="theme" i], aside button[aria-label*="motyw" i]').first();
      if (await themeBtn.count()) {
        const beforeTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
        await themeBtn.click();
        await page.waitForTimeout(250);
        const midTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
        assert(beforeTheme !== midTheme, 'Theme toggle should switch data-theme attribute');
        await themeBtn.click();
        await page.waitForTimeout(200);
        steps.push('PASS: Light/Dark theme toggled cleanly (' + beforeTheme + ' -> ' + midTheme + ' -> ' + beforeTheme + ')');
      }

      assert(consoleErrors.length === 0, 'Console errors detected: ' + consoleErrors.join(' | '));
      assert(pageErrors.length === 0, 'Uncaught page errors detected: ' + pageErrors.join(' | '));

      return { ok: true, steps };
    }`;

    const out = pw(['run-code', runCode]);
    console.log(out.trim());

    if (KEEP_SCREENSHOT) {
      pw(['screenshot', `--filename=${KEEP_SCREENSHOT}`]);
      console.log(`📸 Saved E2E final screenshot to ${KEEP_SCREENSHOT}`);
    }

    console.log('✅ Visiglot E2E Smoke Test PASSED with 0 errors.');
  } finally {
    cleanup();
  }
}

main().catch((err) => {
  console.error('❌ Visiglot E2E Smoke Test FAILED:\n', err.message || err);
  process.exit(1);
});
