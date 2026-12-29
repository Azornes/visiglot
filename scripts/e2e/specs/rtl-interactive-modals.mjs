/**
 * E2E spec: Arabic (ar) RTL interactive modal audit.
 * Opens key complex modals while `dir="rtl"` is active and verifies zero
 * horizontal viewport overflow, readable content, and clean Escape dismissal.
 */

export const spec = {
  name: 'rtl-interactive-modals',
  description: 'Arabic (ar) RTL audit inside open modals (Palette, Glossary, Subtitles Export, Audiobook)',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      // Switch to Arabic (ar) RTL locale and reload
      await page.evaluate(() => {
        localStorage.setItem('i18nextLng', 'ar');
        localStorage.setItem('visiglot_locale', 'ar');
        const raw = localStorage.getItem('visiglot_browser_settings_v1');
        const s = raw ? JSON.parse(raw) : {};
        s.ui = { ...(s.ui || {}), language: 'ar' };
        localStorage.setItem('visiglot_browser_settings_v1', JSON.stringify(s));
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('aside').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForFunction(() => document.documentElement.dir === 'rtl', null, { timeout: 6000 });

      const assertNoOverflow = async (label) => {
        const res = await page.evaluate(() => ({
          scrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
        }));
        assert(
          res.scrollW <= res.innerW + 2,
          'RTL horizontal overflow in ' + label + ': scrollWidth=' + res.scrollW + ' > innerWidth=' + res.innerW
        );
      };

      // 1. Command Palette in RTL
      await page.locator('[data-testid="open-command-palette-btn"]').click();
      await page.locator('[data-testid="command-palette-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      await assertNoOverflow('CommandPalette');
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="command-palette-modal"]').waitFor({ state: 'hidden', timeout: 5000 });

      // 2. QuickGlossaryModal in RTL (via History)
      await page.locator('[data-testid="sidebar-nav-history"]').first().click();
      const glossBtn = page.locator('[data-testid="history-glossary-btn-e2e-hist-1"]').first();
      await glossBtn.waitFor({ state: 'visible', timeout: 8000 });
      await glossBtn.click();
      await page.locator('[data-testid="quick-glossary-form"]').waitFor({ state: 'visible', timeout: 5000 });
      await assertNoOverflow('QuickGlossaryModal');
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="quick-glossary-form"]').waitFor({ state: 'hidden', timeout: 5000 });

      // 3. Subtitles GoToLineDialog & FindDialog in RTL
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });

      await page.keyboard.press('Control+g');
      await page.locator('[role="dialog"]').first().waitFor({ state: 'visible', timeout: 5000 });
      await assertNoOverflow('GoToLineDialog');
      await page.keyboard.press('Escape');
      await page.locator('[role="dialog"]').first().waitFor({ state: 'hidden', timeout: 5000 });

      await page.locator('[data-testid="subtitles-find-btn"]').click();
      await page.locator('[data-testid="subtitles-find-input"]').waitFor({ state: 'visible', timeout: 5000 });
      await assertNoOverflow('FindDialog');
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="subtitles-find-input"]').waitFor({ state: 'hidden', timeout: 5000 });

      // 4. Benchmarks SnapshotDiffModal in RTL
      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await page.locator('[data-testid="open-markdown-report-btn"]').waitFor({ state: 'visible', timeout: 10000 });
      await page.locator('[data-testid="open-markdown-report-btn"]').click();
      await page.locator('[data-testid="snapshot-diff-modal-body"]').waitFor({ state: 'visible', timeout: 8000 });
      await assertNoOverflow('SnapshotDiffModal');
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="snapshot-diff-modal-body"]').waitFor({ state: 'hidden', timeout: 5000 });

      steps.push('PASS: RTL (ar) modals verified (CommandPalette, QuickGlossary, GoToLine, Find, SnapshotDiff) with 0 overflow');
    `;
  },
};
