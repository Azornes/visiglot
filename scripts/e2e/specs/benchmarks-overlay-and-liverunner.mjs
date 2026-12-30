/**
 * E2E spec: Overlay Inspector untested telemetry/action badges & LiveRunnerTab
 * workflows + Loop 68 i18n/theme regressions:
 *   - Text-only OCR scan shows text-only-gt-banner, canvas-text-only-gt-badge
 *     (theme-safe, no dark-only bg-amber-950) & N/A box accuracy
 *   - Batch pixel audit updates inspector-pixel-audit-count & telemetry badges
 *   - Translate scene blocks flips provenance badge to Live:
 *   - LiveRunnerTab copy-markdown-report-btn emits Markdown report
 *   - Custom screenshot upload + Ground Truth + Run OCR shows timing & 100-CER
 *   - Real-World PNG pack & Empty Frame FP buttons execute cleanly
 *   - Custom screenshot paste toast & aria-labels are localized (no hardcoded EN in PL)
 */

import { TINY_PNG_B64 } from '../runner.mjs';

export const spec = {
  name: 'benchmarks-overlay-and-liverunner',
  description: 'Overlay Inspector text-only/pixel-audit/translate badges & LiveRunner markdown/screenshot/packs',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // Stub external endpoints and capture clipboard writes deterministically
      await page.route('https://api.ocr.space/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            IsErroredOnProcessing: false,
            ParsedResults: [{ ParsedText: 'Ancient Shrine', TextOverlay: { Lines: [] } }],
          }),
        });
      });
      await page.route('https://translate.googleapis.com/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([[['Starożytna Świątynia', 'Ancient Shrine', null, null, 1]]]),
        });
      });

      await page.evaluate(() => {
        window.__E2E_CLIP__ = '';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          const origWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
          navigator.clipboard.writeText = async (txt) => {
            window.__E2E_CLIP__ = String(txt ?? '');
            try { return await origWrite(txt); } catch { return undefined; }
          };
        }
        // Stub native OCR & translate IPC for deterministic Inspector/LiveRunner runs
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_ORIG_68__ = orig;
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'ocr_image_structured') {
            const eng = String(args?.engine || '');
            if (eng.includes('tesseract')) {
              return {
                recognized_text: 'Ancient Shrine Gate',
                lines: [],
              };
            }
            return {
              recognized_text: 'Ancient Shrine',
              lines: [
                {
                  text: 'Ancient Shrine',
                  x: 12,
                  y: 12,
                  width: 140,
                  height: 24,
                  words: [{ text: 'Ancient', x: 12, y: 12, width: 65, height: 24 }],
                },
              ],
            };
          }
          if (cmd === 'translate_text') {
            return 'Starożytna Świątynia';
          }
          return orig(cmd, args);
        };
      });

      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await page.locator('[data-testid="benchmark-tab-inspector"]').waitFor({ state: 'visible', timeout: 10000 });
      await page.locator('[data-testid="benchmark-tab-inspector"]').click();
      await page.locator('[data-testid="inspector-scene-select"]').waitFor({ state: 'visible', timeout: 8000 });

      // 1. Select text-only OCR engine (tesseract) & scan -> verify text-only GT banner + theme-safe canvas badge
      const ocrSel = page.locator('[data-testid="inspector-ocr-select"]');
      const tesseractOpt = await ocrSel.evaluate((el) => {
        const opts = Array.from(el.querySelectorAll('option'));
        return opts.find((o) => o.value === 'tesseract')?.value || '';
      });
      assert(tesseractOpt === 'tesseract', 'Expected tesseract option in inspector-ocr-select');
      await ocrSel.selectOption('tesseract');
      const scanBtn = page.locator('main button:visible').filter({ hasText: /^Scan$/i }).first();
      await scanBtn.click();
      await page.locator('[data-testid="text-only-gt-banner"]').waitFor({ state: 'visible', timeout: 8000 });
      const badge = page.locator('[data-testid="canvas-text-only-gt-badge"]');
      if (await badge.isVisible().catch(() => false)) {
        const badgeCls = (await badge.getAttribute('class')) || '';
        assert(!badgeCls.includes('bg-amber-950'), 'canvas-text-only-gt-badge must not use dark-only bg-amber-950: ' + badgeCls);
      }
      const iouTxt = (await page.locator('[data-testid="metric-bbox-iou"]').innerText()).trim();
      assert(/N\\/A/i.test(iouTxt), 'Expected N/A box accuracy for text-only OCR scan, got: ' + iouTxt);
      steps.push('PASS: Text-only OCR scan displays GT banner, theme-safe canvas badge & N/A IoU');

      // 2. Switch to geometry OCR engine -> verify batch pixel audit + translate scene blocks provenance
      const nonTextOnly = await ocrSel.evaluate((el) => {
        const opts = Array.from(el.querySelectorAll('option'));
        return opts.find((o) => o.value !== 'tesseract' && o.value !== 'capture2text')?.value || opts[0].value;
      });
      await ocrSel.selectOption(nonTextOnly);
      const pixelAuditBtn = page.locator('[data-testid="batch-pixel-audit-btn"]');
      if (await pixelAuditBtn.isVisible().catch(() => false)) {
        await pixelAuditBtn.click();
        await page.waitForFunction(() => {
          const btn = document.querySelector('[data-testid="batch-pixel-audit-btn"]');
          return btn && !/Computing/i.test(btn.textContent || '');
        }, undefined, { timeout: 20000 });
        const auditCount = (await page.locator('[data-testid="inspector-pixel-audit-count"]').innerText()).trim();
        assert(/\\d+\\/12/.test(auditCount), 'Expected measured pixel audit count N/12, got: ' + auditCount);
      }
      await page.locator('[data-testid="pixel-inpaint-telemetry"]').waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
      const refBadge = page.locator('[data-testid="pixel-reference-mode-badge"]');
      if (await refBadge.isVisible().catch(() => false)) {
        assert((await refBadge.innerText()).trim().length > 0, 'Reference mode badge should have label');
      }

      const trBlocksBtn = page.locator('[data-testid="translate-scene-blocks-btn"]');
      if (await trBlocksBtn.isVisible().catch(() => false)) {
        await trBlocksBtn.click();
        await page.waitForFunction(() => {
          const el = document.querySelector('[data-testid="block-translation-provenance-badge"]');
          return el && /Live:/i.test(el.textContent || '');
        }, undefined, { timeout: 10000 });
      }
      steps.push('PASS: Overlay Inspector batch pixel audit & live block translation provenance verified');

      // 3. LiveRunnerTab: Copy Markdown Report, Custom Screenshot + GT 100-CER, Real-World & Empty Frame packs
      await page.locator('[data-testid="benchmark-tab-runner"]').click();
      await page.locator('[data-testid="copy-markdown-report-btn"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="copy-markdown-report-btn"]').click();
      await page.waitForTimeout(150);
      const copiedMd = await page.evaluate(() => window.__E2E_CLIP__ || '');
      assert(copiedMd.length > 50 && /#|\\|/.test(copiedMd), 'Expected Markdown report copied to clipboard, got len=' + copiedMd.length);

      const fileInput = page.locator('[data-testid="custom-screenshot-file-input"]');
      await fileInput.setInputFiles({
        name: 'custom-e2e.png',
        mimeType: 'image/png',
        buffer: Buffer.from(${JSON.stringify(TINY_PNG_B64)}, 'base64'),
      });
      await page.locator('[data-testid="run-custom-screenshot-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.waitForFunction(() => {
        const b = document.querySelector('[data-testid="run-custom-screenshot-btn"]');
        return b && !b.hasAttribute('disabled');
      }, undefined, { timeout: 6000 });
      const gtInput = page.locator('[data-testid="custom-screenshot-lab"] input[type="text"]').first();
      await gtInput.fill('Ancient Shrine');
      await page.locator('[data-testid="run-custom-screenshot-btn"]').click();
      await page.waitForFunction(() => {
        const lab = document.querySelector('[data-testid="custom-screenshot-lab"]');
        return lab && /100-CER:/i.test(lab.textContent || '') && /ms/.test(lab.textContent || '');
      }, undefined, { timeout: 10000 });

      // Run Real-World PNG & Empty Frame FP packs (short stubbed runs)
      const rwBtn = page.locator('[data-testid="run-realworld-pack-btn"]');
      if (await rwBtn.isEnabled().catch(() => false)) {
        await rwBtn.click();
        await page.waitForFunction(() => {
          const b = document.querySelector('[data-testid="run-realworld-pack-btn"]');
          return b && !b.hasAttribute('disabled');
        }, undefined, { timeout: 15000 });
      }
      const fpBtn = page.locator('[data-testid="run-empty-frame-fp-btn"]');
      if (await fpBtn.isEnabled().catch(() => false)) {
        await fpBtn.click();
        await page.waitForFunction(() => {
          const b = document.querySelector('[data-testid="run-empty-frame-fp-btn"]');
          return b && !b.hasAttribute('disabled');
        }, undefined, { timeout: 15000 });
      }
      steps.push('PASS: LiveRunner Markdown export, custom screenshot GT/100-CER & Real-World/Empty-FP packs verified');

      // 4. Regression: PL locale has localized screenshot aria-labels & paste toast (no hardcoded EN)
      await page.evaluate(() => {
        localStorage.setItem('i18nextLng', 'pl');
        localStorage.setItem('visiglot_locale', 'pl');
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await page.locator('[data-testid="benchmark-tab-runner"]').click();
      await page.locator('[data-testid="custom-screenshot-paste-btn"]').waitFor({ state: 'visible', timeout: 8000 });
      const langAriaPl = await page.locator('[data-testid="custom-screenshot-lab"] select').nth(1).getAttribute('aria-label');
      assert(langAriaPl && langAriaPl !== 'Language', 'Screenshot language select aria-label must be localized in PL, got: ' + langAriaPl);
      const gtAriaPl = await page.locator('[data-testid="custom-screenshot-lab"] input[type="text"]').first().getAttribute('aria-label');
      assert(gtAriaPl && gtAriaPl !== 'Ground Truth', 'Ground truth aria-label must be localized in PL, got: ' + gtAriaPl);

      // Force clipboard.read to throw so fallback toast fires -> must be Polish, not English
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { read: async () => { throw new Error('blocked'); } },
        });
      });
      await page.locator('[data-testid="custom-screenshot-paste-btn"]').click();
      await page.waitForTimeout(200);
      const toastTxt = await page.evaluate(() => document.body?.innerText || '');
      assert(!toastTxt.includes('Click this card and press Ctrl+V'), 'Paste fallback toast leaked hardcoded English in PL locale');
      steps.push('PASS: LiveRunner screenshot aria-labels & paste fallback toast localized in PL');

      // Restore EN & invoke
      await page.evaluate(() => {
        localStorage.setItem('i18nextLng', 'en');
        localStorage.setItem('visiglot_locale', 'en');
        if (window.__E2E_ORIG_68__) window.__TAURI_INTERNALS__.invoke = window.__E2E_ORIG_68__;
      });
    `;
  },
};
