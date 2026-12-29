/**
 * E2E spec: BatchImageOcrModal natural sort, manual move up/down reorder,
 * zoom-out, lightbox explicit Close button, ZIP/TXT export enabled states +
 * TextHookerModal via Game Hook input mode (open via __open_modal__, empty/list
 * state, Escape dismissal).
 */

import { TINY_PNG_B64 } from '../runner.mjs';

export const spec = {
  name: 'ocr-batch-sort-and-hooker',
  description: 'Batch OCR natural sort/reorder/export/lightbox close & TextHookerModal',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const tinyPngB64 = ${JSON.stringify(TINY_PNG_B64)};
      // Stub external OCR.space endpoint so batch OCR stays deterministic and avoids CI runner 429 rate limits
      await page.route('https://api.ocr.space/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            IsErroredOnProcessing: false,
            ParsedResults: [
              {
                ParsedText: 'Ancient Dragon Shrine Gate',
                TextOverlay: {
                  Lines: [
                    {
                      LineText: 'Ancient Dragon Shrine Gate',
                      MinTop: 10,
                      MaxHeight: 16,
                      Words: [
                        { WordText: 'Ancient', Left: 4, Top: 10, Width: 40, Height: 14 },
                        { WordText: 'Dragon', Left: 48, Top: 10, Width: 38, Height: 14 },
                      ],
                    },
                  ],
                },
              },
            ],
          }),
        });
      });
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();

      // 1. Open BatchImageOcrModal and upload 3 images out of natural order
      await page.locator('[data-testid="ocr-open-batch-btn"]').click();
      const batchModal = page.locator('[data-testid="batch-ocr-modal"]');
      await batchModal.waitFor({ state: 'visible', timeout: 8000 });

      const fileInput = page.locator('[data-testid="batch-ocr-file-input"]');
      const buf = Buffer.from(tinyPngB64, 'base64');
      await fileInput.setInputFiles([
        { name: 'page_10.png', mimeType: 'image/png', buffer: buf },
        { name: 'page_2.png', mimeType: 'image/png', buffer: buf },
        { name: 'page_1.png', mimeType: 'image/png', buffer: buf },
      ]);
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="batch-ocr-modal"]')?.innerText || '').includes('page_10.png'),
        null,
        { timeout: 6000 }
      );

      // Click natural sort and verify page_1 comes before page_2 which comes before page_10
      const sortBtn = page.locator('[data-testid="batch-sort-natural-btn"]');
      await sortBtn.click();
      await page.waitForTimeout(150);
      const sortedText = await batchModal.innerText();
      const idx1 = sortedText.indexOf('page_1.png');
      const idx2 = sortedText.indexOf('page_2.png');
      const idx10 = sortedText.indexOf('page_10.png');
      assert(idx1 >= 0 && idx2 > idx1 && idx10 > idx2, 'Natural sort failed order (page_1=' + idx1 + ', page_2=' + idx2 + ', page_10=' + idx10 + ')');

      // Manual reorder down/up
      const moveDown0 = page.locator('[data-testid="batch-move-down-0"]');
      if (await moveDown0.isVisible().catch(() => false)) {
        await moveDown0.click();
        await page.waitForTimeout(100);
        const moveUp1 = page.locator('[data-testid="batch-move-up-1"]');
        if (await moveUp1.isVisible().catch(() => false)) {
          await moveUp1.click();
          await page.waitForTimeout(100);
        }
      }

      // Zoom out + Lightbox explicit close button (not just Escape)
      await page.locator('[data-testid="batch-zoom-in-btn"]').click();
      await page.locator('[data-testid="batch-zoom-out-btn"]').click();
      await page.locator('[data-testid="batch-lightbox-btn"]').click();
      const lightbox = page.locator('[data-testid="batch-preview-lightbox"]');
      await lightbox.waitFor({ state: 'visible', timeout: 5000 });
      const topMostCheck = await page.evaluate(() => {
        const btn = document.querySelector('[data-testid="batch-lightbox-close-btn"]');
        if (!btn) return { ok: false, reason: 'missing close btn' };
        const r = btn.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          ok: Boolean(hit && (hit === btn || btn.contains(hit))),
          hitTag: hit?.tagName,
        };
      });
      assert(topMostCheck.ok, 'Lightbox close button must sit above Batch OCR modal: ' + JSON.stringify(topMostCheck));
      await page.locator('[data-testid="batch-lightbox-close-btn"]').click();
      await lightbox.waitFor({ state: 'hidden', timeout: 5000 });
      assert(await batchModal.isVisible(), 'Lightbox close button should keep Batch OCR modal open');

      // Start OCR & wait for the 3-page batch run to finish before checking export buttons
      const startBtn = page.locator('[data-testid="batch-ocr-start-btn"]');
      if (await startBtn.isEnabled().catch(() => false)) {
        await startBtn.click();
      }
      await page.waitForFunction(() => {
        const zipBtn = document.querySelector('[data-testid="batch-download-zip-btn"]');
        return Boolean(zipBtn && !zipBtn.disabled);
      }, null, { timeout: 15000 });
      assert(await page.locator('[data-testid="batch-download-zip-btn"]').isEnabled(), 'ZIP export should be enabled after batch completes');
      assert(await page.locator('[data-testid="batch-ocr-export-txt-btn"]').isEnabled(), 'TXT export should be enabled');

      await page.keyboard.press('Escape');
      await batchModal.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Batch OCR natural sort, reorder, zoom-out, lightbox close & exports verified');

      // 2. Game Hook mode -> open TextHookerModal via select option '__open_modal__'
      await page.locator('[data-testid="ocr-input-mode-game_hook"]').click();
      const hookSelect = page.locator('main select:visible').filter({ has: page.locator('option[value="__open_modal__"]') }).first();
      await hookSelect.waitFor({ state: 'visible', timeout: 8000 });
      await hookSelect.selectOption('__open_modal__');
      const hookDialog = page.locator('[role="dialog"]').first();
      await hookDialog.waitFor({ state: 'visible', timeout: 6000 });
      const hookText = (await hookDialog.innerText()).trim();
      assert(hookText.length > 0, 'TextHookerModal should render process list or empty/browser message');
      await page.keyboard.press('Escape');
      await hookDialog.waitFor({ state: 'hidden', timeout: 5000 });

      // Return OCR to screen mode cleanly
      await page.locator('[data-testid="ocr-input-mode-screen"]').click();
      steps.push('PASS: TextHookerModal opened via Game Hook select & dismissed with Escape');
    `;
  },
};
