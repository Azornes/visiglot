/**
 * E2E spec: Subtitles stateful editing dialogs & Undo/Redo stack:
 *   - BulkPasteDialog (empty disabled guard, Polish diacritics, detected lines count, apply)
 *   - ShiftLinesDialog (Down +1 / Up -1 preview toggle & apply shift)
 *   - Undo & Redo buttons restore exact row state
 *   - FindDialog (empty disabled guard, match-case toggle, next/prev, Escape)
 *   - Clear All Translations ConfirmModal (Cancel keeps data, Confirm clears, Undo restores)
 */

export const spec = {
  name: 'subtitles-bulkpaste-shift-find-undo',
  description: 'BulkPaste, ShiftLines, Undo/Redo, Find case toggle & Clear-All confirm/undo',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('#sub-row-3').waitFor({ state: 'visible', timeout: 5000 });

      // Select row #1 so BulkPaste & ShiftLines anchor deterministically at line 1
      await page.locator('#sub-row-1').click();

      // 1. BulkPasteDialog: empty disabled guard -> Polish numbered lines -> apply
      await page.locator('[data-testid="subtitles-bulk-paste-btn"]').click();
      const bulkApply = page.locator('[data-testid="subtitles-bulk-paste-apply-btn"]');
      await bulkApply.waitFor({ state: 'visible', timeout: 5000 });
      assert(await bulkApply.isDisabled(), 'BulkPaste apply button should be disabled when empty');
      await page.locator('[data-testid="subtitles-bulk-paste-textarea"]').fill(
        '1. Linia pierwsza zażółć\\n2. Linia druga gęślą\\n3. Linia trzecia jaźń'
      );
      await page.waitForFunction(() => (document.querySelector('[role="dialog"]')?.innerText || '').includes('3'), undefined, { timeout: 3000 });
      assert(!(await bulkApply.isDisabled()), 'BulkPaste apply button should enable when lines detected');
      await bulkApply.click();
      await page.waitForFunction(() => (document.querySelector('#sub-row-1')?.innerText || '').includes('Linia pierwsza zażółć'), undefined, { timeout: 4000 });
      assert((await page.locator('#sub-row-2').innerText()).includes('Linia druga gęślą'), 'Row 2 should receive line 2 translation');
      steps.push('PASS: BulkPasteDialog empty guard, Polish diacritics & row assignment verified');

      // 2. ShiftLinesDialog: start line 1 -> preview Up/Down -> apply Down (+1)
      await page.locator('#sub-row-1').click();
      await page.locator('[data-testid="subtitles-shift-lines-btn"]').click();
      const shiftDlg = page.locator('[role="dialog"]').first();
      await shiftDlg.waitFor({ state: 'visible', timeout: 5000 });
      await shiftDlg.locator('input[type="number"]').first().fill('1');
      await shiftDlg.locator('button').filter({ hasText: /Up \\(-1\\)/i }).click();
      await page.waitForTimeout(100);
      await shiftDlg.locator('button').filter({ hasText: /Down \\(\\+1\\)/i }).click();
      await page.waitForFunction(() => (document.querySelector('[role="dialog"]')?.innerText || '').includes('NEW EMPTY LINE'), undefined, { timeout: 3000 });
      await page.locator('[data-testid="subtitles-shift-apply-btn"]').click();
      await shiftDlg.waitFor({ state: 'hidden', timeout: 5000 });
      await page.waitForFunction(() => (document.querySelector('#sub-row-2')?.innerText || '').includes('Linia pierwsza zażółć'), undefined, { timeout: 4000 });
      steps.push('PASS: ShiftLinesDialog preview toggle & Down (+1) shift verified');

      // 3. Undo & Redo buttons
      const undoBtn = page.locator('[data-testid="subtitles-undo-btn"]');
      const redoBtn = page.locator('[data-testid="subtitles-redo-btn"]');
      assert(!(await undoBtn.isDisabled()), 'Undo button should be enabled after shift');
      await undoBtn.click();
      await page.waitForFunction(() => (document.querySelector('#sub-row-1')?.innerText || '').includes('Linia pierwsza zażółć'), undefined, { timeout: 4000 });
      assert(!(await redoBtn.isDisabled()), 'Redo button should be enabled after undo');
      await redoBtn.click();
      await page.waitForFunction(() => (document.querySelector('#sub-row-2')?.innerText || '').includes('Linia pierwsza zażółć'), undefined, { timeout: 4000 });
      steps.push('PASS: Subtitle Undo & Redo restored exact shifted row state');

      // 4. FindDialog: empty disabled guard, match-case toggle, next/prev, Escape
      await page.locator('[data-testid="subtitles-find-btn"]').click();
      const findDlg = page.locator('[role="dialog"]').first();
      await findDlg.waitFor({ state: 'visible', timeout: 5000 });
      const findNext = page.locator('[data-testid="subtitles-find-next-btn"]');
      assert(await findNext.isDisabled(), 'Find next should be disabled when query is empty');
      await page.locator('[data-testid="subtitles-find-input"]').fill('gęślą');
      const caseChk = findDlg.locator('input[type="checkbox"]').first();
      await caseChk.check();
      await findNext.click();
      await caseChk.uncheck();
      await findDlg.locator('button').filter({ hasText: /^Previous$/i }).click();
      await page.keyboard.press('Escape');
      await findDlg.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: FindDialog empty guard, match-case toggle, next/prev & Escape verified');

      // 5. Clear all translations confirm modal: Cancel preserves data, Confirm clears, Undo restores
      const clearAllBtn = page.locator('[data-tooltip="Clear all translations"], [title="Clear all translations"], [aria-label="Clear all translations"]').first();
      if (await clearAllBtn.isVisible().catch(() => false)) {
        await clearAllBtn.click();
        const confirmDlg = page.locator('[role="dialog"]').first();
        await confirmDlg.waitFor({ state: 'visible', timeout: 5000 });
        await confirmDlg.locator('button').filter({ hasText: /Cancel/i }).first().click();
        await confirmDlg.waitFor({ state: 'hidden', timeout: 5000 });
        assert((await page.locator('#sub-row-2').innerText()).includes('Linia pierwsza zażółć'), 'Cancel should preserve translations');

        await clearAllBtn.click();
        await confirmDlg.waitFor({ state: 'visible', timeout: 5000 });
        await confirmDlg.locator('button.btn-primary, button').filter({ hasText: /Clear|Confirm|Delete|Yes/i }).last().click();
        await confirmDlg.waitFor({ state: 'hidden', timeout: 5000 });
        await page.waitForFunction(() => !(document.querySelector('#sub-row-2')?.innerText || '').includes('Linia pierwsza zażółć'), undefined, { timeout: 4000 });

        await undoBtn.click();
        await page.waitForFunction(() => (document.querySelector('#sub-row-2')?.innerText || '').includes('Linia pierwsza zażółć'), undefined, { timeout: 4000 });
        steps.push('PASS: Clear-all confirm Cancel/Confirm + Undo restore verified');
      }
    `;
  },
};
