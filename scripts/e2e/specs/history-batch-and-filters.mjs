/**
 * E2E spec: History Filters Bar (pin favorite + filter favorites, provider
 * filter chips, reset) and History Batch Toolbar (selection mode, Select All,
 * Copy, Delete Selected -> Undo restores all deleted entries cleanly).
 */

export const spec = {
  name: 'history-batch-and-filters',
  description: 'History favorites/provider filters & batch select/delete/undo toolbar',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      await page.locator('[data-testid="sidebar-nav-history"]').first().click();
      await page.locator('[data-testid="history-glossary-btn-e2e-hist-1"]').first().waitFor({ state: 'visible', timeout: 8000 });

      // 1. Pin item #1 as favorite, filter Favorites -> only item #1 remains, then clear filter
      const pinBtn = page.locator('main button:visible[data-tooltip*="Pin"], main button:visible[title*="Pin"], main button:visible[data-tooltip*="favorite" i], main button:visible[title*="favorite" i]').first();
      await pinBtn.click();
      await page.waitForTimeout(150);

      const favFilter = page.locator('[data-testid="history-filter-favorites"]');
      await favFilter.waitFor({ state: 'visible', timeout: 5000 });
      await favFilter.click();
      await page.waitForFunction(() => {
        const text = document.querySelector('main')?.innerText || '';
        return text.includes('Ancient Dragon Shrine') && !text.includes('Critical Strike Damage');
      }, null, { timeout: 5000 });
      await favFilter.click();
      await page.waitForFunction(() => (document.querySelector('main')?.innerText || '').includes('Critical Strike Damage'), null, { timeout: 5000 });
      steps.push('PASS: History favorites pin & filter verified');

      // 2. Provider filter chip (DeepL -> only item #2 visible -> click again resets)
      const deeplChip = page.locator('[data-testid="history-filter-provider-DeepL"]');
      await deeplChip.waitFor({ state: 'visible', timeout: 5000 });
      await deeplChip.click();
      await page.waitForFunction(() => {
        const text = document.querySelector('main')?.innerText || '';
        return text.includes('Critical Strike Damage') && !text.includes('Ancient Dragon Shrine');
      }, null, { timeout: 5000 });
      await deeplChip.click();
      await page.waitForFunction(() => (document.querySelector('main')?.innerText || '').includes('Ancient Dragon Shrine'), null, { timeout: 5000 });
      steps.push('PASS: History provider filter chip verified');

      // 3. Batch selection mode via Select button (or Ctrl+A) -> Select All -> Delete -> Undo
      const selectBtn = page.locator('main button:visible').filter({ hasText: /^Select$/i }).first();
      if (await selectBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await selectBtn.click();
      } else {
        await page.keyboard.press('Control+a');
      }
      const selectAllBtn = page.locator('main button:visible').filter({ hasText: /Select All/i }).first();
      if (await selectAllBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await selectAllBtn.click();
      }
      const deleteSelectedBtn = page.locator('main button:visible').filter({ hasText: /Delete Selected/i }).first();
      await deleteSelectedBtn.waitFor({ state: 'visible', timeout: 5000 });
      await deleteSelectedBtn.click();

      // Confirm modal if shown
      const confirmBtn = page.locator('[role="dialog"] button:visible').filter({ hasText: /Delete|Confirm/i }).last();
      if (await confirmBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await confirmBtn.click();
      }

      // Click Undo toast/bar to restore batch-deleted items
      const undoBtn = page.locator('main button:visible').filter({ hasText: /Undo/i }).first();
      await undoBtn.waitFor({ state: 'visible', timeout: 5000 });
      await undoBtn.click();
      await page.waitForFunction(() => {
        const text = document.querySelector('main')?.innerText || '';
        return text.includes('Ancient Dragon Shrine') && text.includes('Critical Strike Damage') && text.includes('merchant');
      }, null, { timeout: 5000 });
      steps.push('PASS: History batch select-all, delete & undo restore verified');
    `;
  },
};
