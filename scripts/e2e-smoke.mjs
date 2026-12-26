#!/usr/bin/env node
/**
 * Visiglot Automated E2E UI Smoke Test (Chromium via playwright-cli)
 *
 * Covers:
 * - AppShell boot & English i18n integrity
 * - OCR Translator (Single/Multi mode toggle, TranslatorInfoCard EN tooltip, Multi-Provider Word-Level Diff, Quick Glossary modal, Language Presets modal)
 * - Subtitles view (SRT load, bulk paste, inline search FindDialog, ShiftLinesDialog correction)
 * - History view (search, provider filter, pin/unpin favorites, tags, export menu, 1-click Quick Glossary)
 * - AI Assistant (Chat channels, prompt template, send flow)
 * - Benchmarks (lazy benchmark-data load, Snapshot Diff, Markdown Report, History & Trends SVG sparklines)
 * - Settings (General Backup & Restore, Quick Search, Glossary persistence check, extracted tabs)
 * - Arabic (ar) RTL layout & bounds verification
 * - Light/Dark theme toggle round-trip
 *
 * Usage:
 *   npm run test:e2e
 *   E2E_BASE_URL=http://localhost:3000 node scripts/e2e-smoke.mjs
 *
 * Requires a running dev/preview server at E2E_BASE_URL and `playwright-cli` on PATH.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:3000';
const SESSION = `visiglot-e2e-${process.pid}`;
const KEEP_SCREENSHOT = process.env.E2E_SCREENSHOT_PATH || '';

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

function pw(args, { allowFail = false } = {}) {
  try {
    return execFileSync(PW_RUNNER.cmd, [...PW_RUNNER.prefixArgs, `-s=${SESSION}`, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 180000,
    });
  } catch (err) {
    if (allowFail) return '';
    const stdout = err.stdout ? String(err.stdout) : '';
    const stderr = err.stderr ? String(err.stderr) : '';
    const detail = stdout || stderr || err.message || '';
    throw new Error(
      `playwright-cli ${args.join(' ')} failed:\n${detail}`.trim()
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

function bumpPatchVersion(version) {
  const parts = String(version || '0.0.0').split('.').map((n) => Number.parseInt(n, 10));
  const major = Number.isFinite(parts[0]) ? parts[0] : 0;
  const minor = Number.isFinite(parts[1]) ? parts[1] : 0;
  const patch = Number.isFinite(parts[2]) ? parts[2] : 0;
  return `${major}.${minor}.${patch + 1}`;
}

async function main() {
  const appVersion = JSON.parse(fs.readFileSync(path.resolve('src-tauri/tauri.conf.json'), 'utf8')).version;
  const sharedUiVersion = JSON.parse(fs.readFileSync(path.resolve('src/shared-ui/package.json'), 'utf8')).version;
  const sharedUiUpdateVersion = bumpPatchVersion(sharedUiVersion);
  console.log(`🚀 Visiglot E2E Smoke Test against ${BASE_URL} (session: ${SESSION})`);

  try {
    pw(['open', BASE_URL]);
    pw(['resize', '1440', '900']);

    const runCode = `async (page) => {
      const consoleErrors = [];
      const pageErrors = [];
      const uiPerfLogs = [];
      page.setDefaultTimeout(15000);
      page.on('console', (msg) => {
        const text = msg.text();
        if (text.includes('[UI-Perf]')) uiPerfLogs.push(text);
        if (msg.type() === 'error') {
          if (!text.includes('WebSocket')) consoleErrors.push(text);
        }
      });
      page.on('pageerror', (err) => pageErrors.push(String(err)));

      const steps = [];
      const assert = (cond, msg) => {
        if (!cond) throw new Error('E2E ASSERTION FAILED: ' + msg);
      };

      // Grant clipboard permissions so auto-copy translations succeed cleanly in headless Chromium
      try {
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      } catch {}

      // Force clean English locale & seed deterministic History entries for E2E verification
      await page.evaluate(() => {
        try {
          localStorage.setItem('i18nextLng', 'en');
          localStorage.setItem('visiglot_locale', 'en');
          localStorage.setItem('ocr_active_tab', 'ocr');
          localStorage.removeItem('visiglot_benchmark_trend_history_v1');
          const nowIso = new Date().toISOString();
          localStorage.setItem('visiglot_history', JSON.stringify([
            {
              id: 'e2e-hist-1',
              timestamp: nowIso,
              source_text: 'Ancient Dragon Shrine Gate',
              translated_text: 'Brama Starożytnej Świątyni Smoka',
              provider: 'GoogleFree',
              source_lang: 'en',
              target_lang: 'pl',
              is_favorite: false,
            },
            {
              id: 'e2e-hist-2',
              timestamp: nowIso,
              source_text: 'Critical Strike Damage +45%',
              translated_text: 'Obrażenia Krytyczne +45%',
              provider: 'DeepL',
              source_lang: 'en',
              target_lang: 'pl',
              is_favorite: false,
            },
            {
              id: 'e2e-hist-3',
              timestamp: nowIso,
              source_text: 'Press E to interact with merchant',
              translated_text: 'Naciśnij E, aby porozmawiać z kupcem',
              provider: 'BingFree',
              source_lang: 'en',
              target_lang: 'pl',
              is_favorite: false,
            },
          ]));
        } catch {}
      });
      await page.reload({ waitUntil: 'domcontentloaded' });

      // Step 1: Boot & AppShell visible
      const aside = page.locator('aside').first();
      await aside.waitFor({ state: 'visible', timeout: 10000 });
      const initialDir = await page.evaluate(() => document.documentElement.dir || 'ltr');
      assert(initialDir === 'ltr', 'Expected initial EN direction to be ltr, got: ' + initialDir);
      steps.push('PASS: AppShell booted and sidebar visible (dir=ltr)');

      // Step 2: OCR Translator view (Single/Multi mode toggle + Language Presets modal + EN i18n)
      const ocrNav = page.locator('aside button').filter({ hasText: /OCR|Translator/i }).first();
      await ocrNav.click();
      await page.waitForTimeout(450);

      const multiOcrBtn = page.locator('[data-testid="ocr-mode-multi"]').first();
      await multiOcrBtn.waitFor({ state: 'visible', timeout: 8000 });
      await multiOcrBtn.click();
      await page.locator('[data-testid="ocr-multi-selector-bar"]').waitFor({ state: 'visible', timeout: 5000 });

      const singleOcrBtn = page.locator('[data-testid="ocr-mode-single"]').first();
      await singleOcrBtn.click();
      await page.waitForTimeout(200);

      const presetsBtn = page.locator('[data-testid="ocr-open-presets-btn"]').first();
      await presetsBtn.waitFor({ state: 'visible', timeout: 5000 });
      await presetsBtn.click();
      await page.locator('[data-testid="language-presets-modal-body"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="language-presets-close-btn"]').click();
      await page.locator('[data-testid="language-presets-modal-body"]').waitFor({ state: 'hidden', timeout: 5000 });

      // Step 2.0: Batch Image / Comics OCR & Inpainting modal — CBZ/ZIP export buttons + live edit & re-render
      const batchOcrBtn = page.locator('[data-testid="ocr-open-batch-btn"]').first();
      await batchOcrBtn.waitFor({ state: 'visible', timeout: 5000 });
      await batchOcrBtn.click();
      await page.locator('[data-testid="batch-ocr-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="batch-download-cbz-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="batch-download-zip-btn"]').waitFor({ state: 'visible', timeout: 5000 });

      // Upload two out-of-order synthetic PNGs into Batch OCR to verify natural sort, reorder, style sliders, zoom & lightbox
      const tinyPngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      await page.locator('[data-testid="batch-ocr-file-input"]').setInputFiles([
        {
          name: 'manga_page_10.png',
          mimeType: 'image/png',
          buffer: Buffer.from(tinyPngB64, 'base64'),
        },
        {
          name: 'manga_page_2.png',
          mimeType: 'image/png',
          buffer: Buffer.from(tinyPngB64 + 'AA', 'base64'),
        },
      ]);

      const sortNaturalBtn = page.locator('[data-testid="batch-sort-natural-btn"]');
      await sortNaturalBtn.waitFor({ state: 'visible', timeout: 5000 });
      await sortNaturalBtn.click();
      await page.waitForTimeout(150);
      const modalTextAfterSort = await page.locator('[data-testid="batch-ocr-modal"]').innerText();
      assert(
        modalTextAfterSort.indexOf('manga_page_2.png') < modalTextAfterSort.indexOf('manga_page_10.png'),
        'Natural sort should place manga_page_2.png before manga_page_10.png'
      );

      // Move first page down -> manga_page_10.png should now come before manga_page_2.png
      await page.locator('[data-testid="batch-move-down-0"]').click();
      await page.waitForTimeout(150);
      const modalTextAfterMove = await page.locator('[data-testid="batch-ocr-modal"]').innerText();
      assert(
        modalTextAfterMove.indexOf('manga_page_10.png') < modalTextAfterMove.indexOf('manga_page_2.png'),
        'Manual Move Down should swap first page below second page'
      );

      const batchEditTa = page.locator('[data-testid="batch-edit-translation-textarea"]');
      await batchEditTa.waitFor({ state: 'visible', timeout: 5000 });
      await batchEditTa.fill('Edited comic bubble line');

      // Adjust Font Scale & Background Opacity sliders and click Re-render all
      await page.locator('[data-testid="batch-font-scale-slider"]').fill('120');
      await page.locator('[data-testid="batch-bg-opacity-slider"]').fill('80');
      const rerenderBtn = page.locator('[data-testid="batch-rerender-btn"]');
      await rerenderBtn.waitFor({ state: 'visible', timeout: 5000 });
      await rerenderBtn.click();
      await page.waitForTimeout(200);
      await page.locator('[data-testid="batch-rerender-all-btn"]').click();
      await page.waitForTimeout(200);

      // Test Zoom In + Fullscreen Lightbox open & close
      await page.locator('[data-testid="batch-zoom-in-btn"]').click();
      await page.locator('[data-testid="batch-lightbox-btn"]').click();
      await page.locator('[data-testid="batch-preview-lightbox"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="batch-preview-lightbox"]').waitFor({ state: 'hidden', timeout: 5000 });
      // Pressing Escape in lightbox must NOT close the underlying Batch OCR modal
      assert(
        await page.locator('[data-testid="batch-ocr-modal"]').isVisible(),
        'Pressing Escape in Lightbox should keep Batch OCR modal open'
      );

      assert(
        await page.locator('[data-testid="batch-download-cbz-btn"]').isEnabled(),
        'CBZ export button should be enabled when batch queue has images'
      );
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="batch-ocr-modal"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Batch Image / Comics OCR Studio verified (natural sort, manual reorder, style sliders, re-render all, zoom, lightbox & CBZ)');

      // Step 2.0b: Drag-over overlay + Ctrl+V image paste directly onto OCR view (2 images -> auto-opens Batch modal preloaded)
      await page.evaluate(() => {
        const root = document.querySelector('[data-testid="ocr-view-root"]');
        if (!root) return;
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'drag_test.png', { type: 'image/png' }));
        root.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
      });
      await page.locator('[data-testid="ocr-image-drop-overlay"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.evaluate(() => {
        const root = document.querySelector('[data-testid="ocr-view-root"]');
        if (!root) return;
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'drag_test.png', { type: 'image/png' }));
        root.dispatchEvent(new DragEvent('dragleave', { dataTransfer: dt, bubbles: true, cancelable: true }));
      });
      await page.locator('[data-testid="ocr-image-drop-overlay"]').waitFor({ state: 'hidden', timeout: 5000 });

      await page.evaluate((b64) => {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const f1 = new File([bytes], 'pasted_page_1.png', { type: 'image/png' });
        const f2 = new File([bytes], 'pasted_page_2.png', { type: 'image/png' });
        const dt = new DataTransfer();
        dt.items.add(f1);
        dt.items.add(f2);
        const evt = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
        window.dispatchEvent(evt);
      }, tinyPngB64);
      await page.locator('[data-testid="batch-ocr-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="batch-ocr-modal"]').getByText('pasted_page_1.png').waitFor({ state: 'visible', timeout: 5000 });
      const batchModalText = await page.locator('[data-testid="batch-ocr-modal"]').innerText();
      assert(
        batchModalText.includes('pasted_page_1.png') && batchModalText.includes('pasted_page_2.png'),
        'Pasting 2 images onto OCR view should open Batch OCR modal preloaded with both files'
      );
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="batch-ocr-modal"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: OCR Drag & Drop overlay and Ctrl+V image paste auto-preload verified cleanly');

      // Step 2a: Game / Scene Profiles Bar & Watch ROI toggle
      await page.locator('[data-testid="game-profiles-bar"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="ocr-watch-roi-toggle"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="game-profile-save-btn"]').click();
      const profileNameInput = page.locator('[data-testid="game-profile-name-input"]');
      await profileNameInput.waitFor({ state: 'visible', timeout: 5000 });
      await profileNameInput.fill('E2E Custom RPG');
      await page.locator('[data-testid="game-profile-confirm-save-btn"]').click();
      await page.waitForTimeout(200);
      const deleteProfileBtn = page.locator('[data-testid="game-profile-delete-btn"]');
      await deleteProfileBtn.waitFor({ state: 'visible', timeout: 5000 });
      await deleteProfileBtn.click();
      await page.waitForTimeout(150);
      steps.push('PASS: Game Profiles bar (save/delete) and Watch ROI toggle verified');

      // Step 2b: Verify TranslatorInfoCard renders 100% localized EN content on hover
      const providerTrigger = page.locator('#ocr-translation-provider').first();
      await providerTrigger.waitFor({ state: 'visible', timeout: 5000 });
      await providerTrigger.click();
      await page.waitForTimeout(250);
      const deepLOption = page.locator('button[data-selected]:visible').filter({ hasText: /DeepL|Google Translate/i }).first();
      await deepLOption.waitFor({ state: 'visible', timeout: 5000 });
      const infoTrigger = deepLOption.locator('span[role="button"]').first();
      await infoTrigger.waitFor({ state: 'visible', timeout: 5000 });
      await infoTrigger.hover();
      const infoCard = page.locator('[role="tooltip"]').first();
      await infoCard.waitFor({ state: 'visible', timeout: 5000 });
      await page.waitForTimeout(200);
      const infoCardText = await infoCard.innerText();
      assert(
        infoCardText.length > 25 &&
          !infoCardText.includes('Darmowy') &&
          !infoCardText.includes('języków') &&
          !infoCardText.includes('Błyskawiczny') &&
          !infoCardText.includes('Klucz API') &&
          !infoCardText.includes('Wymaga') &&
          !infoCardText.includes('Specjalizacja'),
        'TranslatorInfoCard leaked Polish text in EN mode: ' + infoCardText.slice(0, 140)
      );
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      steps.push('PASS: TranslatorInfoCard hover tooltip localized cleanly in EN');

      // Step 2c: Multi-Provider Word-Level Diff + Quick Glossary from OCR Translator
      await page.locator('[data-testid="ocr-input-mode-text"]').first().click();
      await page.waitForTimeout(200);
      const ocrTextarea = page.locator('[data-testid="ocr-source-textarea"]').first();
      await ocrTextarea.waitFor({ state: 'visible', timeout: 5000 });
      await ocrTextarea.fill('Ancient Dragon Shrine Gate');
      await page.locator('[data-testid="ocr-translation-mode-multi"]').first().click();
      await page.locator('[data-testid="multi-translator-selector-bar"]').waitFor({ state: 'visible', timeout: 5000 });
      const bingChip = page.locator('[data-testid="multi-trans-chip-dynamic:bing"]').first();
      await bingChip.waitFor({ state: 'visible', timeout: 5000 });
      if ((await bingChip.getAttribute('aria-pressed')) !== 'true') {
        await bingChip.click();
        await page.waitForTimeout(150);
      }
      await page.locator('[data-testid="ocr-translate-text-btn"]').first().click();

      const diffToggle = page.locator('[data-testid="multi-diff-toggle"]').first();
      await diffToggle.waitFor({ state: 'visible', timeout: 10000 });
      await diffToggle.click();
      await page.waitForTimeout(250);

      const simBadges = page.locator('[data-testid^="multi-similarity-"]');
      const simCount = await simBadges.count();
      assert(simCount >= 1, 'Expected at least 1 similarity badge when Word-Level Diff is active, found ' + simCount);
      const simText = await simBadges.first().innerText();
      assert(simText.includes('%'), 'Expected similarity badge to display percentage, got: ' + simText);

      const diffMarksCount = await page.locator('mark[data-diff="changed"]').count();
      assert(diffMarksCount >= 1, 'Expected at least 1 highlighted changed word mark in Multi-Provider diff');

      const setBaseBtn = page.locator('[data-testid^="multi-set-baseline-"]').first();
      if (await setBaseBtn.count()) {
        await setBaseBtn.click();
        await page.waitForTimeout(200);
      }

      // Quick Glossary from OCR Translator header button
      const ocrGlossBtn = page.locator('[data-testid="ocr-add-glossary-btn"]').first();
      await ocrGlossBtn.waitFor({ state: 'visible', timeout: 5000 });
      await ocrGlossBtn.click();
      await page.locator('[data-testid="quick-glossary-form"]').waitFor({ state: 'visible', timeout: 5000 });
      const ocrGlossSrc = await page.locator('[data-testid="quick-glossary-source-input"]').inputValue();
      assert(
        ocrGlossSrc.includes('Ancient Dragon Shrine Gate'),
        'Quick Glossary modal from OCR should pre-fill source text, got: ' + ocrGlossSrc
      );
      await page.locator('[data-testid="quick-glossary-save-btn"]').click();
      await page.locator('[data-testid="quick-glossary-form"]').waitFor({ state: 'hidden', timeout: 5000 });

      // Reset OCR view back to single mode, test Translation Memory cache hit + force re-translate
      await page.locator('[data-testid="ocr-translation-mode-single"]').first().click();
      await page.waitForTimeout(200);
      await ocrTextarea.fill('Eternal Starlight Blade');
      await page.locator('[data-testid="ocr-translate-now-btn"]').click();
      await page.waitForTimeout(900);
      // Translate the identical phrase again -> should hit local Translation Memory (0 ms)
      await page.locator('[data-testid="ocr-translate-now-btn"]').click();
      const tmBadge = page.locator('[data-testid="ocr-tm-hit-badge"]').first();
      await tmBadge.waitFor({ state: 'visible', timeout: 5000 });
      const forceRetranslateBtn = page.locator('[data-testid="ocr-force-retranslate-btn"]').first();
      await forceRetranslateBtn.waitFor({ state: 'visible', timeout: 5000 });
      await forceRetranslateBtn.click();
      await tmBadge.waitFor({ state: 'hidden', timeout: 6000 });
      steps.push('PASS: Local Translation Memory hit badge and force re-translate verified');

      // Explain in AI button from OCR Translator -> switches to Chat and creates contextual thread
      const ocrExplainBtn = page.locator('[data-testid="ocr-explain-ai-btn"]').first();
      await ocrExplainBtn.waitFor({ state: 'visible', timeout: 5000 });
      await ocrExplainBtn.click();
      await page.locator('[data-testid="chat-threads-sidebar"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForTimeout(350);
      const explainStreamText = await page.locator('[data-testid="chat-messages-list"]').innerText();
      assert(
        explainStreamText.includes('Eternal Starlight Blade'),
        'Explain in AI from OCR should open Chat and submit the source phrase, got: ' + explainStreamText.slice(0, 160)
      );
      steps.push('PASS: Explain in AI from OCR navigated to Chat and created contextual thread');

      // Return to OCR tab and reset input mode to screen
      await ocrNav.click();
      await page.waitForTimeout(300);
      await page.locator('[data-testid="ocr-input-mode-screen"]').first().click();
      await page.waitForTimeout(200);

      const ocrMainText = await page.locator('main').innerText();
      assert(
        !ocrMainText.includes('Gotowy do pracy') &&
          !ocrMainText.includes('Przechwyć ekran') &&
          !ocrMainText.includes('Szybki endpoint webowy') &&
          !ocrMainText.includes('Szybki i darmowy endpoint') &&
          !ocrMainText.includes('Chiński → PL'),
        'OCR view leaked Polish labels or engine descriptions in EN locale'
      );
      steps.push('PASS: OCR Multi-Provider Word-Level Diff, baseline switching, Quick Glossary modal, and EN i18n verified');

      // Step 3: Subtitles view — load sample SRT, bulk paste, search (FindDialog), and shift lines (ShiftLinesDialog)
      const subsNav = page.locator('aside button').filter({ hasText: /Subtitles|Napisy/i }).first();
      await subsNav.click();
      await page.waitForTimeout(450);
      const subsText = await page.locator('main').innerText();
      assert(
        !subsText.includes('Nie wczytano żadnego pliku napisów'),
        'Subtitles view leaked Polish empty state string in EN locale'
      );

      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('#sub-row-4').waitFor({ state: 'visible', timeout: 5000 });

      // Bulk paste translations starting at row #3 (with fixable batch numbering prefix for QA check)
      await page.locator('#sub-row-3').click();
      await page.locator('[data-testid="subtitles-bulk-paste-btn"]').click();
      const bulkTextarea = page.locator('[data-testid="subtitles-bulk-paste-textarea"]');
      await bulkTextarea.waitFor({ state: 'visible', timeout: 5000 });
      await bulkTextarea.fill('[3] Sprawdź kompas i ruszaj na północ.' + String.fromCharCode(10) + 'Nie łam pieczęci przed końcem rytuału.');
      await page.locator('[data-testid="subtitles-bulk-paste-apply-btn"]').click();
      await bulkTextarea.waitFor({ state: 'hidden', timeout: 5000 });
      const row3Text = await page.locator('#sub-row-3').innerText();
      const row4Text = await page.locator('#sub-row-4').innerText();
      assert(row3Text.includes('Sprawdź kompas'), 'Bulk paste should populate translation in row #3, got: ' + row3Text);
      assert(row4Text.includes('Nie łam pieczęci'), 'Bulk paste should populate translation in row #4, got: ' + row4Text);

      // Subtitle QA Panel + Auto-Fix + Undo/Redo round-trip
      await page.locator('[data-testid="subtitles-qa-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-qa-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      const qaAutofixBtn = page.locator('[data-testid="subtitles-qa-autofix-btn"]');
      await qaAutofixBtn.waitFor({ state: 'visible', timeout: 5000 });
      await qaAutofixBtn.click();
      await page.waitForTimeout(250);
      const row3AfterFix = await page.locator('#sub-row-3').innerText();
      assert(!row3AfterFix.includes('[3] Sprawdź'), 'QA Auto-Fix should strip batch numbering prefix from row #3, got: ' + row3AfterFix);
      await page.locator('[data-testid="subtitles-undo-btn"]').click();
      await page.waitForTimeout(200);
      const row3AfterUndo = await page.locator('#sub-row-3').innerText();
      assert(row3AfterUndo.includes('[3] Sprawdź'), 'Subtitle Undo should restore pre-fix row #3 text, got: ' + row3AfterUndo);
      await page.locator('[data-testid="subtitles-redo-btn"]').click();
      await page.waitForTimeout(200);
      const row3AfterRedo = await page.locator('#sub-row-3').innerText();
      assert(!row3AfterRedo.includes('[3] Sprawdź'), 'Subtitle Redo should re-apply QA Auto-Fix to row #3, got: ' + row3AfterRedo);
      await page.locator('[data-testid="subtitles-qa-toggle-btn"]').click();
      await page.waitForTimeout(150);
      steps.push('PASS: Subtitle QA Panel auto-fix and Undo/Redo stack verified');

      // Find phrase via FindDialog
      await page.locator('[data-testid="subtitles-find-btn"]').click();
      const findInput = page.locator('[data-testid="subtitles-find-input"]');
      await findInput.waitFor({ state: 'visible', timeout: 5000 });
      await findInput.fill('Dragon');
      await page.locator('[data-testid="subtitles-find-next-btn"]').click();
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      const findStatus = await page.locator('[data-testid="subtitles-status-message"]').innerText();
      assert(findStatus.includes('#2'), 'FindDialog should locate Dragon at row #2, status: ' + findStatus);

      // Shift lines via ShiftLinesDialog
      await page.locator('[data-testid="subtitles-shift-lines-btn"]').click();
      const shiftApplyBtn = page.locator('[data-testid="subtitles-shift-apply-btn"]');
      await shiftApplyBtn.waitFor({ state: 'visible', timeout: 5000 });
      await shiftApplyBtn.click();
      await shiftApplyBtn.waitFor({ state: 'hidden', timeout: 5000 });
      const shiftStatus = await page.locator('[data-testid="subtitles-status-message"]').innerText();
      assert(
        shiftStatus.toLowerCase().includes('shift') || shiftStatus.includes('#2'),
        'ShiftLinesDialog should report shifted lines in status bar, got: ' + shiftStatus
      );
      steps.push('PASS: Subtitles SRT workflow verified (load, bulk paste, FindDialog search, ShiftLinesDialog shift)');

      // Translation & Dubbing mode toggles (independent + dubbing-only column hiding)
      await page.locator('[data-testid="subtitles-translation-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="subtitles-col-original"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="subtitles-dubbing-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-dubbing-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="subtitles-translation-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-translation-panel"]').waitFor({ state: 'hidden', timeout: 5000 });
      await page.locator('[data-testid="subtitles-col-original"]').waitFor({ state: 'hidden', timeout: 5000 });
      await page.locator('[data-testid="subtitles-translation-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-translation-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="subtitles-col-original"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="subtitles-dubbing-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      const qaMenuBtn = page.locator('[data-testid="subtitles-dubbing-panel"] button').filter({ hasText: /QA|Quality|Review/i }).first();
      if (await qaMenuBtn.isVisible().catch(() => false)) {
        await qaMenuBtn.click();
        const advBtn = page.locator('[data-testid="dubbing-advanced-tools-btn"]');
        if (await advBtn.isVisible().catch(() => false)) {
          await advBtn.click();
          await page.locator('[data-testid="dubbing-advanced-tools-modal"]').waitFor({ state: 'visible', timeout: 5000 });
          await page.locator('[data-testid="dubbing-adv-tab-repair"]').click();
          await page.locator('[data-testid="dubbing-adv-tab-recast"]').click();
          await page.locator('[data-testid="dubbing-adv-tab-dispatch"]').click();
          await page.keyboard.press('Escape');
          await page.locator('[data-testid="dubbing-advanced-tools-modal"]').waitFor({ state: 'hidden', timeout: 5000 });
          steps.push('PASS: Dubbing Advanced Tools modal verified (Blocks, Repair, Recast, Dispatch)');
        }
      }
      // Verify Video Export Mux view exposes dedicated Background M&E Track slot
      const exportTabBtn = page.locator('[data-testid="subtitles-dubbing-panel"] button').filter({ hasText: /Export|Eksport/i }).first();
      if (await exportTabBtn.isVisible().catch(() => false)) {
        await exportTabBtn.click();
        const openMuxBtn = page.locator('[data-testid="dubbing-export-video-btn"]');
        if (await openMuxBtn.isVisible().catch(() => false)) {
          await openMuxBtn.click();
          await page.locator('[data-testid="video-mux-background-audio-input"]').waitFor({ state: 'visible', timeout: 5000 });
          await page.locator('[data-testid="dubbing-mux-back-btn"]').click();
          await page.locator('[data-testid="subtitles-dubbing-panel"]').waitFor({ state: 'visible', timeout: 5000 });
          steps.push('PASS: Video Export Mux dedicated Background M&E Track slot verified');
        }
      }
      await page.locator('[data-testid="subtitles-dubbing-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-dubbing-panel"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Subtitles Translation/Dubbing independent toggles & dubbing-only column hiding verified');

      // Step 3.5: Audiobooks Studio (paste text -> create project -> segment list -> metadata/cleanup -> export modal)
      const audiobooksNav = page.locator('[data-testid="sidebar-nav-audiobooks"]').first();
      await audiobooksNav.waitFor({ state: 'visible', timeout: 8000 });
      await audiobooksNav.click();
      await page.waitForTimeout(350);

      await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
      await page.locator('[data-testid="audiobook-paste-textarea"]').waitFor({ state: 'visible', timeout: 5000 });
      const nl = String.fromCharCode(10);
      await page.locator('[data-testid="audiobook-paste-textarea"]').fill('# Chapter 1' + nl + nl + 'First narration paragraph.' + nl + nl + '# Chapter 2' + nl + nl + 'Second chapter text.');
      await page.locator('[data-testid="audiobook-paste-submit-btn"]').click();
      await page.locator('[data-testid="audiobook-segment-0"]').waitFor({ state: 'visible', timeout: 5000 });

      // Workspace switcher (Full / Script / QA)
      const wsSwitcher = page.locator('[data-testid="audiobook-workspace-switcher"]');
      await wsSwitcher.waitFor({ state: 'visible', timeout: 5000 });
      await wsSwitcher.locator('button').filter({ hasText: /^Script$/i }).click();
      await page.waitForTimeout(150);
      await wsSwitcher.locator('button').filter({ hasText: /^QA$/i }).click();
      await page.waitForTimeout(150);
      await wsSwitcher.locator('button').filter({ hasText: /^Full$/i }).click();
      await page.waitForTimeout(150);

      // Range regeneration controls
      await page.locator('[data-testid="audiobook-range-input"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-range-btn"]').waitFor({ state: 'visible', timeout: 5000 });

      // Global Find & Replace across all chapters
      await page.locator('[data-testid="audiobook-find-replace-toggle"]').click();
      await page.locator('[data-testid="audiobook-find-replace-bar"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-global-find-input"]').fill('narration');
      await page.locator('[data-testid="audiobook-global-replace-input"]').fill('spoken');
      await page.locator('[data-testid="audiobook-global-replace-btn"]').click();
      await page.waitForTimeout(200);
      const replacedSegText = await page.locator('[data-testid="audiobook-segment-0"] textarea').first().inputValue();
      assert(
        replacedSegText.includes('spoken') && !replacedSegText.includes('narration'),
        'Global Find & Replace should update text in segment 0 (got: ' + replacedSegText + ')'
      );
      await page.locator('[data-testid="audiobook-find-replace-toggle"]').click();
      await page.locator('[data-testid="audiobook-find-replace-bar"]').waitFor({ state: 'hidden', timeout: 5000 });

      // Metadata modal: Pronunciation lexicon + Cache cleanup
      await page.locator('[data-testid="audiobook-metadata-btn"]').click();
      await page.locator('[data-testid="pronunciation-term-input"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="pronunciation-term-input"]').fill('AI');
      await page.locator('[data-testid="pronunciation-spoken-input"]').fill('ej aj');
      await page.locator('[data-testid="pronunciation-add-btn"]').click();
      await page.waitForTimeout(150);
      assert(
        (await page.locator('[data-testid="pronunciation-term-input"]').inputValue()) === '',
        'Adding a pronunciation rule should clear the term input'
      );
      await page.locator('[data-testid="audiobook-cleanup-cache-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-cleanup-cache-btn"]').click();
      await page.waitForTimeout(200);
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="audiobook-cleanup-cache-btn"]').waitFor({ state: 'hidden', timeout: 5000 });

      // Verify Export Modal (MP4 cover toggle, AI disclosure, mastering preset, Audacity ZIP, SFX cues, estimated size)
      await page.locator('[data-testid="audiobook-export-btn"]').click();
      await page.locator('[data-testid="audiobook-export-format-mp4"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-export-format-mp4"]').click();
      await page.locator('[data-testid="audiobook-export-cover-toggle"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-export-ai-disclosure-toggle"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-export-mastering-select"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-export-mastering-select"]').selectOption('voice-warm');
      await page.locator('[data-testid="audiobook-export-estimated-size"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-add-sfx-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-export-format-audacity"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-export-format-audacity"]').click();
      await page.locator('[data-testid="audiobook-export-mastering-select"]').waitFor({ state: 'hidden', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="audiobook-export-format-mp4"]').waitFor({ state: 'hidden', timeout: 5000 });

      steps.push('PASS: Audiobooks Studio verified (navigation, paste import, range regen, global Find/Replace, pronunciation lexicon, cache cleanup & Export Modal MP4/Audacity/mastering/AI-disclosure/cover/SFX/size)');

      // Step 4: History view (search, provider filter, pin/unpin entries)
      const historyNav = page.locator('aside button').filter({ hasText: /History|Historia/i }).first();
      await historyNav.click();
      await page.waitForTimeout(450);

      const historySearch = page.locator('[data-testid="history-search-input"]').first();
      await historySearch.waitFor({ state: 'visible', timeout: 8000 });
      await historySearch.fill('Dragon');
      await page.waitForTimeout(200);
      const searchedHistoryText = await page.locator('main').innerText();
      assert(
        searchedHistoryText.includes('Ancient Dragon Shrine Gate') &&
          !searchedHistoryText.includes('Critical Strike Damage +45%'),
        'History search should filter down to matching Dragon entry'
      );
      await historySearch.fill('');
      await page.waitForTimeout(200);

      const deepLChip = page.locator('[data-testid="history-filter-provider-DeepL"]').first();
      await deepLChip.click();
      await page.waitForTimeout(200);
      const filteredProviderText = await page.locator('main').innerText();
      assert(
        filteredProviderText.includes('Critical Strike Damage +45%') &&
          !filteredProviderText.includes('Ancient Dragon Shrine Gate'),
        'History provider filter should isolate DeepL entries'
      );
      await deepLChip.click(); // reset provider filter
      await page.waitForTimeout(200);

      const pinBtn = page.locator('[data-testid="history-pin-btn-e2e-hist-2"]').first();
      await pinBtn.click();
      await page.waitForTimeout(200);
      const pinnedAttr = await pinBtn.getAttribute('aria-pressed');
      assert(pinnedAttr === 'true', 'History pin button should report aria-pressed=true after pinning');

      const favFilterBtn = page.locator('[data-testid="history-filter-favorites"]').first();
      await favFilterBtn.click();
      await page.waitForTimeout(200);
      const favText = await page.locator('main').innerText();
      assert(
        favText.includes('Critical Strike Damage +45%') &&
          !favText.includes('Ancient Dragon Shrine Gate'),
        'Favorites filter should show only pinned history entries'
      );
      await favFilterBtn.click();
      await page.waitForTimeout(150);

      // History tags: add tag -> filter by tag -> reset -> verify Export menu (Markdown/CSV/Anki) -> remove tag
      const addTagBtn = page.locator('[data-testid="history-add-tag-btn-e2e-hist-1"]').first();
      await addTagBtn.waitFor({ state: 'visible', timeout: 5000 });
      await addTagBtn.click();
      const tagInput = page.locator('[data-testid="history-tag-input-e2e-hist-1"]').first();
      await tagInput.waitFor({ state: 'visible', timeout: 5000 });
      await tagInput.fill('rpg');
      await tagInput.press('Enter');
      await page.waitForTimeout(200);

      const rpgTagChip = page.locator('[data-testid="history-filter-tag-rpg"]').first();
      await rpgTagChip.waitFor({ state: 'visible', timeout: 5000 });
      await rpgTagChip.click();
      await page.waitForTimeout(200);
      const tagFilteredText = await page.locator('main').innerText();
      assert(
        tagFilteredText.includes('Ancient Dragon Shrine Gate') &&
          !tagFilteredText.includes('Critical Strike Damage +45%'),
        'History tag filter should isolate #rpg entries'
      );
      await rpgTagChip.click();
      await page.waitForTimeout(150);

      // Verify Export dropdown menu exposes Markdown, CSV, and Anki options
      await page.locator('[data-testid="history-export-menu-btn"]').first().click();
      await page.locator('[data-testid="history-export-menu"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="history-export-markdown"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.locator('[data-testid="history-export-csv"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.locator('[data-testid="history-export-anki"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.locator('[data-testid="history-export-menu-btn"]').first().click();
      await page.waitForTimeout(150);

      // Remove the #rpg tag cleanly
      const removeRpgTagBtn = page.locator('button[aria-label*="rpg" i]').first();
      if (await removeRpgTagBtn.count()) {
        await removeRpgTagBtn.click();
        await page.waitForTimeout(150);
      }

      // 1-click Quick Glossary directly from a History card
      const histGlossBtn = page.locator('[data-testid="history-glossary-btn-e2e-hist-2"]').first();
      await histGlossBtn.waitFor({ state: 'visible', timeout: 5000 });
      await histGlossBtn.click();
      await page.locator('[data-testid="quick-glossary-form"]').waitFor({ state: 'visible', timeout: 5000 });
      const histGlossSrc = await page.locator('[data-testid="quick-glossary-source-input"]').inputValue();
      const histGlossTgt = await page.locator('[data-testid="quick-glossary-target-input"]').inputValue();
      assert(
        histGlossSrc === 'Critical Strike Damage +45%' && histGlossTgt === 'Obrażenia Krytyczne +45%',
        'History Quick Glossary modal should pre-fill both source & target, got: ' + histGlossSrc + ' -> ' + histGlossTgt
      );
      await page.locator('[data-testid="quick-glossary-save-btn"]').click();
      await page.locator('[data-testid="quick-glossary-form"]').waitFor({ state: 'hidden', timeout: 5000 });

      // Verify refactored HistoryEntryCard + Floating Text Selection Action Toolbar
      await page.locator('[data-testid="history-entry-card-e2e-hist-1"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.evaluate(() => {
        const el = document.querySelector('[data-testid="history-source-text-e2e-hist-1"]');
        if (!el) return;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const textNode = walker.nextNode();
        if (!textNode || !textNode.textContent) return;
        const range = document.createRange();
        range.setStart(textNode, 0);
        range.setEnd(textNode, Math.min(14, textNode.textContent.length));
        const sel = window.getSelection();
        if (!sel) return;
        sel.removeAllRanges();
        sel.addRange(range);
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 400, clientY: 300 }));
      });
      const selToolbar = page.locator('[data-testid="text-selection-toolbar"]');
      await selToolbar.waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="selection-bar-glossary"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.locator('[data-testid="selection-bar-explain"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.locator('[data-testid="selection-bar-tts"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.locator('[data-testid="selection-bar-copy"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.keyboard.press('Escape');
      await selToolbar.waitFor({ state: 'hidden', timeout: 5000 });

      steps.push('PASS: History view search, provider filter, pin/favorites, tags, export menu, Quick Glossary, and TextSelectionToolbar verified');

      // Step 5: AI Assistant (Chat) view — persistent threads sidebar, new thread, search, send flow
      const chatNav = page.locator('aside button').filter({ hasText: /AI Assistant|Asystent AI|Chat/i }).first();
      await chatNav.click();
      await page.waitForTimeout(450);

      await page.locator('[data-testid="chat-threads-sidebar"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="chat-new-thread-btn"]').click();
      await page.waitForTimeout(200);
      const threadSearch = page.locator('[data-testid="chat-thread-search"]');
      await threadSearch.waitFor({ state: 'visible', timeout: 5000 });
      await threadSearch.fill('Explain');
      await page.waitForTimeout(150);
      await threadSearch.fill('');
      await page.waitForTimeout(150);

      const chatInput = page.locator('[data-testid="chat-input"]').first();
      await chatInput.waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="chat-channel-tab-grok"]').click();
      await page.waitForTimeout(150);
      await page.locator('[data-testid="chat-channel-tab-chatgpt"]').click();
      await page.waitForTimeout(150);
      await page.locator('[data-testid="chat-template-donghua"]').click();
      const filledPrompt = await chatInput.inputValue();
      assert(filledPrompt.trim().length > 5, 'Chat template chip should populate prompt textarea');
      await page.locator('[data-testid="chat-send-btn"]').click();
      await page.waitForTimeout(450);
      const chatStreamText = await page.locator('[data-testid="chat-messages-list"]').innerText();
      assert(
        chatStreamText.includes(filledPrompt.trim().slice(0, 18)),
        'Chat message stream should append the user prompt after send'
      );
      steps.push('PASS: AI Assistant (Chat) persistent threads sidebar, search, channel switching, prompt template, and send flow verified');

      // Step 6: Benchmarks view + EN i18n check + Snapshot Diff + Markdown + History & Trends
      const benchNav = page.locator('aside button').filter({ hasText: /Benchmarks|Benchmark/i }).first();
      await benchNav.click();
      await page.waitForTimeout(700);
      const benchMainText = await page.locator('main').innerText();
      assert(
        !benchMainText.includes('Wiarygodność') &&
          !benchMainText.includes('Brak wyników') &&
          !benchMainText.includes('Średni błąd'),
        'Benchmarks view leaked Polish lab labels in EN locale'
      );

      // Polish TTS catalog benchmark card (local runner + Whisper WER toggle + JSON export)
      await page.locator('[data-testid="polish-tts-catalog-card"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="polish-tts-run-benchmark-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="polish-tts-verify-whisper-toggle"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="polish-tts-export-json-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      steps.push('PASS: Polish TTS catalog card controls (run, Whisper toggle, JSON export) verified');

      const diffBtn = page.locator('[data-testid="open-snapshot-diff-btn"]').first();
      await diffBtn.waitFor({ state: 'visible', timeout: 8000 });
      await diffBtn.click();
      await page.locator('[data-testid="snapshot-diff-modal-body"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.waitForTimeout(300);

      await page.locator('[data-testid="snapshot-capture-baseline-btn"]').click();
      await page.locator('[data-testid="snapshot-diff-results"]').waitFor({ state: 'visible', timeout: 5000 });
      steps.push('PASS: Benchmarks Snapshot Diff baseline captured and delta table rendered');

      await page.locator('[data-testid="snapshot-modal-tab-markdown"]').click();
      const mdPreview = await page.locator('[data-testid="snapshot-markdown-preview"]').innerText();
      assert(mdPreview.includes('# Visiglot'), 'Markdown report should include Visiglot header');
      steps.push('PASS: Markdown Report tab rendered valid report');

      await page.locator('[data-testid="snapshot-modal-tab-trends"]').click();
      await page.locator('[data-testid="benchmark-trends-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="trends-run-label-input"]').fill('E2E Run #1');
      await page.locator('[data-testid="trends-save-run-btn"]').click();
      await page.locator('[data-testid="trends-runs-list"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="benchmark-trends-panel"] svg[role="img"]').first().waitFor({ state: 'visible', timeout: 5000 });
      const svgCount = await page.locator('[data-testid="benchmark-trends-panel"] svg[role="img"]').count();
      assert(svgCount >= 4, 'Expected at least 4 SVG sparklines in History & Trends panel, found ' + svgCount);
      steps.push('PASS: History & Trends saved run and rendered ' + svgCount + ' SVG sparklines');

      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);

      // Step 7: Settings view + Backup & Restore + extracted tabs EN i18n verification
      const settingsNav = page.locator('aside button').filter({ hasText: /Settings|Ustawienia/i }).last();
      await settingsNav.click();
      await page.waitForTimeout(600);
      const settingsNavText = await page.locator('main').innerText();
      assert(
        !settingsNavText.includes('Główne i Wygląd'),
        'Settings navigation leaked Polish group header in EN locale'
      );

      // Check General tab Backup & Restore controls
      const generalTab = page.locator('main button:visible').filter({ hasText: /^General$/i }).first();
      if (await generalTab.count()) {
        await generalTab.click();
        await page.waitForTimeout(300);
      }
      await page.locator('[data-testid="settings-backup-include-profiles"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-offline-mode-toggle"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-live-mcp-toggle-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-backup-include-tm"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-backup-include-history"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-export-profile-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-import-profile-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-export-profile-btn"]').click();
      await page.locator('[data-testid="settings-backup-feedback"]').waitFor({ state: 'visible', timeout: 5000 });

      // Check Settings Quick Search -> jump directly to Translation Glossary section
      const quickSearchInput = page.locator('[data-testid="settings-quick-search-input"]').first();
      await quickSearchInput.waitFor({ state: 'visible', timeout: 5000 });
      await quickSearchInput.fill('glossary');
      await page.locator('[data-testid="settings-quick-search-results"]').waitFor({ state: 'visible', timeout: 5000 });
      const glossaryResultBtn = page.locator('[data-testid="settings-search-result-translation-glossary"]').first();
      await glossaryResultBtn.waitFor({ state: 'visible', timeout: 5000 });
      await glossaryResultBtn.click();
      await page.waitForTimeout(350);

      // Verify Glossary Manager: add term, verify list renders, verify live preview replacement
      const glossSrc = page.locator('[data-testid="glossary-source-input"]').first();
      await glossSrc.waitFor({ state: 'visible', timeout: 5000 });
      await glossSrc.fill('Soul Core');
      await page.locator('[data-testid="glossary-target-input"]').first().fill('Spirit Core');
      await page.locator('[data-testid="glossary-add-btn"]').first().click();
      await page.waitForTimeout(250);
      const glossListText = await page.locator('[data-testid="glossary-entries-list"]').innerText();
      assert(
        glossListText.includes('Soul Core') &&
          glossListText.includes('Spirit Core') &&
          glossListText.includes('Critical Strike Damage +45%'),
        'Glossary list should display Soul Core -> Spirit Core and the entry added from History'
      );

      // Glossary CSV/JSON Export buttons & Import with live duplicate preview + merge mode
      await page.locator('[data-testid="glossary-export-json-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="glossary-export-csv-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="glossary-import-toggle-btn"]').click();
      const glossImportTa = page.locator('[data-testid="glossary-import-textarea"]');
      await glossImportTa.waitFor({ state: 'visible', timeout: 5000 });
      await glossImportTa.fill('source,target' + String.fromCharCode(10) + 'Soul Core,Updated Spirit Core' + String.fromCharCode(10) + 'Void Blade,Ostrze Pustki');
      await page.locator('[data-testid="glossary-import-preview"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="glossary-import-merge-mode"]').selectOption('overwrite');
      await page.locator('[data-testid="glossary-import-confirm-btn"]').click();
      await page.waitForTimeout(250);
      const glossListAfterImport = await page.locator('[data-testid="glossary-entries-list"]').innerText();
      assert(
        glossListAfterImport.includes('Void Blade') &&
          glossListAfterImport.includes('Ostrze Pustki') &&
          glossListAfterImport.includes('Updated Spirit Core'),
        'Glossary CSV import with overwrite merge mode should add Void Blade and update Soul Core, got: ' + glossListAfterImport.slice(0, 200)
      );
      steps.push('PASS: Glossary CSV/JSON export & import with live duplicate preview and overwrite merge mode verified');

      // Verify Pre-/Post-Translation Text Cleanup Rules section & Live Sandbox on Translation tab
      await page.locator('[data-testid="cleanup-rules-section"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="cleanup-preset-strip_rich_tags"]').click();
      await page.waitForTimeout(150);
      const preSandboxText = await page.locator('[data-testid="cleanup-sandbox-pre-output"]').innerText();
      assert(
        !preSandboxText.includes('<color=') && preSandboxText.includes('Ancient'),
        'Strip rich tags preset should strip <color=...> tags in live PRE sandbox, got: ' + preSandboxText
      );
      // Verify inline invalid regex validation blocks adding broken pattern
      const cleanupPatternInput = page.locator('[data-testid="cleanup-rule-pattern-input"]');
      await cleanupPatternInput.fill('[unclosed');
      await page.locator('[data-testid="cleanup-rule-error"]').waitFor({ state: 'visible', timeout: 5000 });
      // Add a custom POST plain replacement rule and verify POST sandbox reflects it
      await page.locator('[data-testid="cleanup-rule-stage-select"]').selectOption('post');
      await page.locator('[data-testid="cleanup-rule-regex-toggle"]').uncheck();
      await cleanupPatternInput.fill('Dragon');
      await page.locator('[data-testid="cleanup-rule-replacement-input"]').fill('Wyvern');
      await page.locator('[data-testid="cleanup-rule-add-btn"]').click();
      await page.waitForTimeout(150);
      const postSandboxText = await page.locator('[data-testid="cleanup-sandbox-post-output"]').innerText();
      assert(
        postSandboxText.includes('Wyvern'),
        'Custom POST rule should transform Dragon -> Wyvern in live POST sandbox, got: ' + postSandboxText
      );
      steps.push('PASS: Text Cleanup Rules (1-click preset, inline regex validation, custom Post rule & Live Pre/Post Sandbox) verified');

      // Verify Translation Memory Manager section on Translation tab
      await page.locator('[data-testid="tm-manager-section"]').waitFor({ state: 'visible', timeout: 5000 });
      const tmSearchInput = page.locator('[data-testid="tm-search-input"]');
      await tmSearchInput.waitFor({ state: 'visible', timeout: 5000 });
      await tmSearchInput.fill('Eternal');
      await page.waitForTimeout(150);
      await tmSearchInput.fill('');
      await page.locator('[data-testid="tm-export-tmx-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      steps.push('PASS: Translation Memory Manager section (search, TMX export) verified');

      // Check extracted tabs for EN localization (zero hardcoded Polish headers)
      const tabChecks = [
        { pattern: /^Subtitles/i, forbidden: 'Konfiguruj wielkość paczek' },
        { pattern: /^OCR/i, forbidden: 'Rozpoznawanie tekstu (OCR)' },
        { pattern: /^Translation/i, forbidden: 'Tłumaczenia tekstu' },
        { pattern: /^LLM|AI Models/i, forbidden: 'Modele LLM i AI' },
        { pattern: /^Speech/i, forbidden: 'Rozpoznawanie mowy (Speech-to-Text)' },
        { pattern: /^TTS|Speech Synthesis|Voice Synthesis|Text-to-Speech/i, forbidden: 'Synteza mowy (Text-to-Speech)' },
        { pattern: /^Model Center/i, forbidden: 'Centrum Modeli' },
        { pattern: /^Plugins/i, forbidden: 'Menedżer wtyczek' },
      ];
      for (const tc of tabChecks) {
        const tabBtn = page.locator('main button:visible').filter({ hasText: tc.pattern }).first();
        if (await tabBtn.count()) {
          await tabBtn.click();
          await page.waitForTimeout(250);
          const tabBody = await page.locator('main').innerText();
          assert(
            !tabBody.includes(tc.forbidden),
            'Settings tab (' + tc.pattern + ') leaked Polish text in EN locale: ' + tc.forbidden
          );
          if (String(tc.pattern).includes('TTS')) {
            const runtimeSubTab = page.locator('main button:visible').filter({ hasText: /Dubbing & Hardware/i }).first();
            await runtimeSubTab.waitFor({ state: 'visible', timeout: 5000 });
            await runtimeSubTab.click();
            await page.waitForTimeout(200);
            await page.locator('[data-testid="tts-speaker-similarity-threshold-input"]').waitFor({ state: 'visible', timeout: 5000 });
            const restartInput = page.locator('[data-testid="tts-audiocpp-restart-every-input"]');
            if (await restartInput.isVisible().catch(() => false)) {
              await restartInput.waitFor({ state: 'visible', timeout: 5000 });
            }
            steps.push('PASS: Settings TTS WeSpeaker threshold & audio.cpp restart controls verified');
          }
        }
      }
      // Check Appearance tab for localized EN color/theme preset labels (no Polish preset leaks)
      const appearanceTab = page.locator('main button:visible').filter({ hasText: /^Appearance$/i }).first();
      if (await appearanceTab.count()) {
        await appearanceTab.click();
        await page.waitForTimeout(300);
        const appearanceBody = await page.locator('main').innerText();
        assert(
          !appearanceBody.includes('Koralowy') && !appearanceBody.includes('Ciepły Antracyt'),
          'Appearance tab leaked Polish color preset labels in EN locale'
        );
        const accentDropdownTrigger = page.locator('button[aria-label*="Accent" i]').first();
        if (await accentDropdownTrigger.count()) {
          await accentDropdownTrigger.click();
          await page.waitForTimeout(200);
          const dropdownText = await page.locator('body').innerText();
          assert(
            dropdownText.includes('Coral (Visiglot)') || dropdownText.includes('Emerald'),
            'Expected localized EN color preset labels in Accent dropdown'
          );
          await page.keyboard.press('Escape');
          await page.waitForTimeout(150);
        }
      }
      // Check About tab: CMR-style live resource version checker (up-to-date, update available, single refresh, EN localization)
      const currentAppVersion = ${JSON.stringify(appVersion)};
      const currentSharedUiVersion = ${JSON.stringify(sharedUiVersion)};
      const nextSharedUiVersion = ${JSON.stringify(sharedUiUpdateVersion)};
      let mockSharedUiVersion = nextSharedUiVersion;
      await page.route('https://raw.githubusercontent.com/Azornes/visiglot/master/src-tauri/tauri.conf.json', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ version: currentAppVersion }),
        });
      });
      await page.route('https://raw.githubusercontent.com/Azornes/shared-ui/main/package.json', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ version: mockSharedUiVersion }),
        });
      });
      const aboutTab = page.locator('main button:visible').filter({ hasText: /^About$/i }).first();
      if (await aboutTab.count()) {
        await aboutTab.click();
        await page.locator('[data-testid="about-check-updates-btn"]').waitFor({ state: 'visible', timeout: 5000 });
        await page.locator('[data-testid="about-resource-version-status"][data-status="update_available"]').first().waitFor({ state: 'visible', timeout: 8000 });
        const aboutBody = await page.locator('main').innerText();
        assert(
          aboutBody.includes('(latest: v' + currentAppVersion + ')') && aboutBody.includes('(update: v' + nextSharedUiVersion + ')'),
          'About tab should show current Visiglot v' + currentAppVersion + ' and available shared-ui v' + nextSharedUiVersion + ' update, got: ' + aboutBody.slice(0, 300)
        );
        assert(
          !aboutBody.includes('Zasoby i linki') && !aboutBody.includes('Sprawdź aktualizacje'),
          'About tab leaked Polish labels in EN locale'
        );
        const summaryBefore = await page.locator('[data-testid="about-updates-summary"]').innerText();
        assert(
          summaryBefore.includes('1 of 2'),
          'Expected updates summary to report 1 of 2 updates available, got: ' + summaryBefore
        );

        // Single-resource refresh recovers shared-ui to up-to-date
        mockSharedUiVersion = currentSharedUiVersion;
        const singleRefreshBtns = page.locator('[data-testid="about-check-single-btn"]');
        assert((await singleRefreshBtns.count()) === 2, 'Expected 2 per-resource version check buttons');
        await singleRefreshBtns.nth(1).click();
        await page.waitForTimeout(350);
        const summaryAfter = await page.locator('[data-testid="about-updates-summary"]').innerText();
        assert(
          summaryAfter.includes('2/2'),
          'Expected updates summary to report 2/2 up to date after single refresh, got: ' + summaryAfter
        );
      }
      await page.unroute('https://raw.githubusercontent.com/Azornes/visiglot/master/src-tauri/tauri.conf.json');
      await page.unroute('https://raw.githubusercontent.com/Azornes/shared-ui/main/package.json');
      steps.push('PASS: Settings Backup & Restore, Quick Search, Glossary Manager, Appearance presets, About resource version checker, and all extracted tabs localized cleanly in EN');

      // Step 8: Global Command Palette (Ctrl+Shift+P -> Glossary -> Benchmarks)
      await page.keyboard.press('Control+Shift+P');
      const paletteModal = page.locator('[data-testid="command-palette-modal"]');
      await paletteModal.waitFor({ state: 'visible', timeout: 5000 });
      const paletteInput = page.locator('[data-testid="command-palette-input"]');
      await paletteInput.fill('Glossary');
      await page.waitForTimeout(150);
      await paletteInput.press('Enter');
      await paletteModal.waitFor({ state: 'hidden', timeout: 5000 });
      await page.locator('[data-testid="glossary-source-input"]').waitFor({ state: 'visible', timeout: 5000 });

      await page.keyboard.press('Control+Shift+P');
      await paletteModal.waitFor({ state: 'visible', timeout: 5000 });
      await paletteInput.fill('Benchmarks');
      await page.waitForTimeout(150);
      await paletteInput.press('Enter');
      await paletteModal.waitFor({ state: 'hidden', timeout: 5000 });
      await page.locator('[data-testid="open-snapshot-diff-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      steps.push('PASS: Global Command Palette (Ctrl+Shift+P) jumped directly to Settings Glossary and Benchmarks');

      // Step 8.5: Speech Recordings Modal, handy-keys capture button, Onboarding & What's New modals
      const ocrNavForVoice = page.locator('aside button').filter({ hasText: /OCR|Translator/i }).first();
      await ocrNavForVoice.click();
      await page.waitForTimeout(300);
      const voiceModeBtn = page.locator('[data-testid="ocr-input-mode-voice"]').first();
      await voiceModeBtn.waitFor({ state: 'visible', timeout: 5000 });
      await voiceModeBtn.click();
      await page.waitForTimeout(300);
      const recHistoryBtn = page.locator('[data-testid="ocr-recordings-history-btn"]').first();
      await recHistoryBtn.waitFor({ state: 'visible', timeout: 5000 });
      await recHistoryBtn.click();
      await page.locator('[data-testid="speech-recordings-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      const diarizeRecBtn = page.locator('[data-testid="speech-recording-diarize-btn"]').first();
      if (await diarizeRecBtn.count()) {
        await diarizeRecBtn.click();
        await page.locator('[data-testid="speech-recording-diarize-results"]').first().waitFor({ state: 'visible', timeout: 5000 });
      }
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="speech-recordings-modal"]').waitFor({ state: 'hidden', timeout: 5000 });

      const settingsNavForSpeech = page.locator('aside button').filter({ hasText: /Settings|Ustawienia/i }).last();
      await settingsNavForSpeech.click();
      await page.waitForTimeout(350);
      const hotkeysTabBtn = page.locator('main button:visible').filter({ hasText: /Hotkeys|Shortcuts|Skróty/i }).first();
      await hotkeysTabBtn.waitFor({ state: 'visible', timeout: 5000 });
      await hotkeysTabBtn.click();
      await page.locator('[data-testid="capture-handy-hotkey-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="capture-handy-llm-hotkey-btn"]').waitFor({ state: 'visible', timeout: 5000 });

      const aboutTabBtn = page.locator('main button:visible').filter({ hasText: /About|O aplikacji/i }).first();
      await aboutTabBtn.waitFor({ state: 'visible', timeout: 5000 });
      await aboutTabBtn.click();
      await page.locator('[data-testid="about-setup-wizard-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="about-setup-wizard-btn"]').click();
      await page.locator('[data-testid="onboarding-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="onboarding-modal"]').waitFor({ state: 'hidden', timeout: 5000 });

      await page.locator('[data-testid="about-whats-new-btn"]').click();
      await page.locator('[data-testid="whats-new-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="whats-new-modal"]').waitFor({ state: 'hidden', timeout: 5000 });

      const checkUpdateBtn = page.locator('[data-testid="about-check-update-btn"]');
      await checkUpdateBtn.waitFor({ state: 'visible', timeout: 5000 });
      await checkUpdateBtn.click();
      await page.locator('[data-testid="about-update-status"]').waitFor({ state: 'visible', timeout: 5000 });

      const modelCenterTabBtn = page.locator('main button:visible').filter({ hasText: /Model Center|Centrum Modeli/i }).first();
      await modelCenterTabBtn.waitFor({ state: 'visible', timeout: 5000 });
      await modelCenterTabBtn.click();
      await page.locator('[data-testid="model-center-hardware-advisor"]').waitFor({ state: 'visible', timeout: 5000 });
      const diarizeChip = page.locator('[data-testid="model-center-filter-diarize"]');
      await diarizeChip.waitFor({ state: 'visible', timeout: 5000 });
      const quantSelect = page.locator('[data-testid="model-center-quant-select"]').first();
      if (await quantSelect.count()) {
        const optionCount = await quantSelect.locator('option').count();
        if (optionCount > 1) {
          const secondVal = await quantSelect.locator('option').nth(1).getAttribute('value');
          if (secondVal) {
            await quantSelect.selectOption(secondVal);
          }
        }
      }
      await diarizeChip.click();
      await page.waitForTimeout(200);
      await page.locator('[data-testid="model-center-filter-all"]').click();
      steps.push('PASS: SpeechRecordingsModal, handy-keys capture controls (primary+LLM), updater status, Model Center advisor/diarize/quant, OnboardingModal, and WhatsNewModal verified');

      // Step 9: Arabic (ar) RTL switching + layout integrity assertions
      const settingsNavForRtl = page.locator('aside button').filter({ hasText: /Settings|Ustawienia/i }).last();
      await settingsNavForRtl.click();
      await page.waitForTimeout(350);
      if (await generalTab.count()) {
        await generalTab.click();
        await page.waitForTimeout(300);
      }
      const langSelectBtn = page.locator('#app-ui-language').first();
      await langSelectBtn.waitFor({ state: 'visible', timeout: 5000 });
      await langSelectBtn.click();
      await page.waitForTimeout(200);
      const arabicOption = page.locator('button:visible').filter({ hasText: /العربية/ }).first();
      await arabicOption.waitFor({ state: 'visible', timeout: 5000 });
      await arabicOption.click();
      await page.waitForTimeout(450);

      const rtlState = await page.evaluate(() => {
        const asideEl = document.querySelector('aside');
        const mainEl = document.querySelector('main');
        const asideRect = asideEl ? asideEl.getBoundingClientRect() : null;
        const mainRect = mainEl ? mainEl.getBoundingClientRect() : null;
        const visibleNavButtons = Array.from(document.querySelectorAll('aside button'))
          .map((btn) => btn.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0);
        return {
          dir: document.documentElement.dir,
          lang: document.documentElement.lang,
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          asideRect: asideRect ? { x: asideRect.x, y: asideRect.y, w: asideRect.width, h: asideRect.height } : null,
          mainRect: mainRect ? { x: mainRect.x, y: mainRect.y, w: mainRect.width, h: mainRect.height } : null,
          visibleNavCount: visibleNavButtons.length,
        };
      });

      assert(rtlState.dir === 'rtl', 'Expected document.documentElement.dir === "rtl" in Arabic, got: ' + rtlState.dir);
      assert(rtlState.asideRect && rtlState.asideRect.w >= 48 && rtlState.asideRect.h >= 300, 'Sidebar lost layout bounds in RTL');
      assert(rtlState.mainRect && rtlState.mainRect.w >= 600 && rtlState.mainRect.h >= 300, 'Main content area lost layout bounds in RTL');
      assert(rtlState.asideRect.x > rtlState.mainRect.x, 'In RTL layout, sidebar should sit to the right of main content');
      assert(rtlState.visibleNavCount >= 5, 'Expected >= 5 visible nav buttons in RTL sidebar, got: ' + rtlState.visibleNavCount);
      assert(
        rtlState.scrollWidth <= rtlState.innerWidth + 24,
        'Unexpected horizontal overflow in RTL mode: scrollWidth=' + rtlState.scrollWidth + ' > innerWidth=' + rtlState.innerWidth
      );

      // Verify OCR view also renders cleanly in RTL
      const firstNavInRtl = page.locator('aside button').first();
      await firstNavInRtl.click();
      await page.waitForTimeout(350);
      const rtlOcrOverflow = await page.evaluate(() => ({
        dir: document.documentElement.dir,
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      assert(rtlOcrOverflow.dir === 'rtl', 'RTL dir must persist across tab switches');
      assert(
        rtlOcrOverflow.scrollWidth <= rtlOcrOverflow.innerWidth + 24,
        'Unexpected horizontal overflow in OCR view under RTL'
      );

      // Switch back to English via Settings -> General -> #app-ui-language
      const settingsNavRtl = page.locator('aside button').filter({ hasText: /الإعدادات|Settings|Ustawienia/i }).last();
      await settingsNavRtl.click();
      await page.waitForTimeout(350);
      const generalTabRtl = page.locator('main button:visible').filter({ hasText: /عام|General/i }).first();
      if (await generalTabRtl.count()) {
        await generalTabRtl.click();
        await page.waitForTimeout(250);
      }
      await page.locator('#app-ui-language').first().click();
      await page.waitForTimeout(200);
      await page.locator('button:visible').filter({ hasText: /English/i }).first().click();
      await page.waitForTimeout(350);
      const restoredDir = await page.evaluate(() => document.documentElement.dir || 'ltr');
      assert(restoredDir === 'ltr', 'Expected dir to return to ltr after switching back to English, got: ' + restoredDir);
      steps.push('PASS: Arabic (ar) RTL layout verified (dir=rtl, sidebar right-aligned, no overflow/lost elements, restored to ltr)');

      // Step 10: Compact side-by-side game window viewport (760x700) overflow check
      await page.setViewportSize({ width: 760, height: 700 });
      await page.waitForTimeout(300);
      const compactViews = [
        { name: 'OCR', selector: () => page.locator('aside button').filter({ hasText: /OCR|Translator/i }).first() },
        { name: 'History', selector: () => page.locator('aside button').filter({ hasText: /History|Historia/i }).first() },
        { name: 'Settings', selector: () => page.locator('aside button').filter({ hasText: /Settings|Ustawienia/i }).last() },
      ];
      for (const view of compactViews) {
        await view.selector().click();
        await page.waitForTimeout(300);
        const metrics = await page.evaluate(() => {
          const mainEl = document.querySelector('main');
          const mainRect = mainEl ? mainEl.getBoundingClientRect() : null;
          return {
            innerWidth: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            mainWidth: mainRect ? mainRect.width : 0,
            mainHeight: mainRect ? mainRect.height : 0,
          };
        });
        assert(
          metrics.scrollWidth <= metrics.innerWidth + 24,
          'Compact 760x700 horizontal overflow in ' + view.name + ': scrollWidth=' + metrics.scrollWidth + ' > innerWidth=' + metrics.innerWidth
        );
        assert(
          metrics.mainWidth >= 420 && metrics.mainHeight >= 400,
          'Compact 760x700 main area too small in ' + view.name + ': ' + metrics.mainWidth + 'x' + metrics.mainHeight
        );
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(250);
      steps.push('PASS: Compact side-by-side game window (760x700) verified with zero horizontal overflow across OCR, History, and Settings');

      // Step 11: Theme toggle round-trip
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
      assert(uiPerfLogs.length === 0, 'Unexpected [UI-Perf] debug spam in default production console: ' + uiPerfLogs.join(' | '));

      return { ok: true, steps };
    }`;

    const tmpCodePath = path.join(os.tmpdir(), `visiglot-e2e-${process.pid}.js`);
    fs.writeFileSync(tmpCodePath, runCode, 'utf8');
    let out = '';
    try {
      out = pw(['run-code', `--filename=${tmpCodePath}`]);
    } finally {
      try {
        fs.unlinkSync(tmpCodePath);
      } catch {}
    }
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
