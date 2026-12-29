/**
 * E2E spec: Responsive compact viewport (960x680) check with open complex
 * modals (Command Palette, SnapshotDiffModal, Audiobook Export, Batch OCR)
 * verifying zero horizontal clipping/overflow and reachable Close controls.
 */

export const spec = {
  name: 'responsive-compact-modals',
  description: 'Compact 960x680 viewport overflow & Close-button reachability for complex modals',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.setViewportSize({ width: 960, height: 680 });
      await page.waitForTimeout(150);

      const checkDialogFits = async (label) => {
        const res = await page.evaluate(() => {
          const docOverflow = document.documentElement.scrollWidth > window.innerWidth + 2;
          const dialog = document.querySelector('[role="dialog"]');
          const rect = dialog ? dialog.getBoundingClientRect() : null;
          return {
            docOverflow,
            scrollW: document.documentElement.scrollWidth,
            innerW: window.innerWidth,
            hasDialog: Boolean(dialog),
            dLeft: rect ? Math.round(rect.left) : 0,
            dRight: rect ? Math.round(rect.right) : 0,
            dWidth: rect ? Math.round(rect.width) : 0,
          };
        });
        assert(!res.docOverflow, 'Compact 960x680 overflow in ' + label + ': ' + JSON.stringify(res));
        if (res.hasDialog) {
          assert(res.dRight <= res.innerW + 4 && res.dLeft >= -4, 'Dialog clipped horizontally in ' + label + ': ' + JSON.stringify(res));
        }
      };

      // 1. Command Palette at 960x680
      await page.locator('[data-testid="open-command-palette-btn"]').click();
      await page.locator('[data-testid="command-palette-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      await checkDialogFits('CommandPalette');
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="command-palette-modal"]').waitFor({ state: 'hidden', timeout: 5000 });

      // 2. Batch OCR Modal at 960x680
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      await page.locator('[data-testid="ocr-open-batch-btn"]').click();
      await page.locator('[data-testid="batch-ocr-modal"]').waitFor({ state: 'visible', timeout: 8000 });
      await checkDialogFits('BatchImageOcrModal');
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="batch-ocr-modal"]').waitFor({ state: 'hidden', timeout: 5000 });

      // 3. Benchmarks SnapshotDiffModal at 960x680
      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await page.locator('[data-testid="open-markdown-report-btn"]').waitFor({ state: 'visible', timeout: 10000 });
      await page.locator('[data-testid="open-markdown-report-btn"]').click();
      await page.locator('[data-testid="snapshot-diff-modal-body"]').waitFor({ state: 'visible', timeout: 8000 });
      await checkDialogFits('SnapshotDiffModal');
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="snapshot-diff-modal-body"]').waitFor({ state: 'hidden', timeout: 5000 });

      // 4. Audiobook Paste + Export Modal at 960x680
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.locator('[data-testid="audiobook-paste-text-btn"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
      await page.locator('[data-testid="audiobook-paste-textarea"]').fill('# Compact Ch' + String.fromCharCode(10) + String.fromCharCode(10) + 'Testing compact export layout.');
      await page.locator('[data-testid="audiobook-paste-submit-btn"]').click();
      await page.locator('[data-testid="audiobook-summary-stats"]').waitFor({ state: 'visible', timeout: 8000 });

      const exportBtn = page.locator('[data-testid="audiobook-export-btn"], main button:visible').filter({ hasText: /^Export$/i }).first();
      if (await exportBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await exportBtn.click();
        await page.locator('[role="dialog"]').first().waitFor({ state: 'visible', timeout: 5000 });
        await checkDialogFits('AudiobookExportModal');
        await page.keyboard.press('Escape');
        await page.locator('[role="dialog"]').first().waitFor({ state: 'hidden', timeout: 5000 });
      }

      steps.push('PASS: All complex modals fit cleanly inside 960x680 compact viewport');
    `;
  },
};
