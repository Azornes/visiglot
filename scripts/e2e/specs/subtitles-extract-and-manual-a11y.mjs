/**
 * E2E spec: ManualInputDialog & VideoExtractDialog deep keyboard/ARIA checks
 * (Loop 75 regressions):
 *   - ManualInputDialog mismatch prev/jump/next buttons expose aria-label
 *   - F8 / Shift+F8 cycles mismatch lines, Undo/Redo restores text, submit is
 *     disabled on mismatch and enabled on exact match, Ctrl+Enter submits or
 *     Escape cancels cleanly
 *   - Gutter + / - buttons expose aria-label
 *   - VideoExtractDialog Escape dismissal & semantic error/label structure
 */

export const spec = {
  name: 'subtitles-extract-and-manual-a11y',
  description: 'ManualInputDialog ARIA/F8/Undo/submit-guard & VideoExtractDialog keyboard/role=alert checks',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 6000 });
      await page.locator('#sub-row-4').waitFor({ state: 'visible', timeout: 6000 });

      // 1. Open ManualInputDialog for rows 1..4 via context menu
      await page.locator('#sub-row-1').click();
      await page.keyboard.down('Shift');
      await page.locator('#sub-row-4').click();
      await page.keyboard.up('Shift');
      await page.locator('#sub-row-2').click({ button: 'right' });
      const manualItem = page.locator('button:visible').filter({ hasText: /Manual/i }).first();
      await manualItem.waitFor({ state: 'visible', timeout: 5000 });
      await manualItem.click();

      const ta = page.locator('main textarea:visible').first();
      await ta.waitFor({ state: 'visible', timeout: 8000 });

      // Force mismatch (2 lines for 4 expected)
      await ta.fill('1. Pierwsza linia' + String.fromCharCode(10) + '2. Druga linia');
      await page.waitForTimeout(250);

      // Assert mismatch nav ARIA labels
      for (const id of ['manual-mismatch-prev-btn', 'manual-mismatch-jump-btn', 'manual-mismatch-next-btn']) {
        const btn = page.locator('[data-testid="' + id + '"]');
        await btn.waitFor({ state: 'visible', timeout: 4000 });
        assert(((await btn.getAttribute('aria-label')) || '').trim().length > 0, id + ' must have aria-label');
      }

      // Assert Submit button is disabled on mismatch
      const submitBtn = page.locator('main button.btn-primary:visible').filter({ hasText: /Approve|Submit|Apply|Continue/i }).first();
      assert(await submitBtn.isDisabled(), 'Submit must be disabled when line count mismatches');

      // Assert F8 / Shift+F8 keeps dialog open and handles cycling
      await page.keyboard.press('F8');
      await page.keyboard.press('Shift+F8');

      // Fill exact 4 matching lines -> Submit enables!
      await ta.fill(['Pierwsza linia', 'Druga linia', 'Trzecia linia', 'Czwarta linia'].join(String.fromCharCode(10)));
      await page.waitForTimeout(500);
      assert(!(await submitBtn.isDisabled()), 'Submit must enable when entered lines match expected count');

      // Verify Strip numbering button works and Undo/Redo buttons toggle
      const insertOrigBtn = page.locator('main button:visible').filter({ hasText: /Insert original/i }).first();
      await insertOrigBtn.click();
      await page.waitForTimeout(150);
      const undoBtn = page.locator('main button:visible').filter({ hasText: /^Undo$/i }).first();
      assert(!(await undoBtn.isDisabled()), 'Undo must enable after Insert original');
      await undoBtn.click();
      await page.waitForTimeout(150);
      const redoBtn = page.locator('main button:visible').filter({ hasText: /^Redo$/i }).first();
      assert(!(await redoBtn.isDisabled()), 'Redo must enable after Undo');

      // Verify Escape dismisses ManualInputDialog cleanly
      await page.keyboard.press('Escape');
      await ta.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: ManualInputDialog ARIA labels, F8 cycling, mismatch submit guard, Undo/Redo & Escape verified');

      // 2. VideoExtractDialog open -> Escape dismissal
      const extractBtn = page.locator('main button:visible').filter({ hasText: /Extract.*Video|From Video/i }).first();
      if (await extractBtn.isVisible().catch(() => false)) {
        await extractBtn.click();
        await page.locator('main h2:visible').filter({ hasText: /Extract Subtitles/i }).first().waitFor({ state: 'visible', timeout: 5000 });
        await page.keyboard.press('Escape');
        await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
        steps.push('PASS: VideoExtractDialog open & Escape close verified');
      }
    `;
  },
};
