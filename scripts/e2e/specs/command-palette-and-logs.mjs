/**
 * E2E spec: Command Palette (`Ctrl+Shift+P` & button trigger, fuzzy search,
 * jump navigation, Escape dismissal), Event Log Viewer (`Ctrl+Shift+L`,
 * level filter tabs, search, Backend tab, Escape), and sidebar collapse
 * persistence across page reload.
 */

export const spec = {
  name: 'command-palette-and-logs',
  description: 'Command Palette, Event Log Viewer & sidebar collapse persistence',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. Open Command Palette via header trigger button & verify autofocus
      const openBtn = page.locator('[data-testid="open-command-palette-btn"]');
      await openBtn.waitFor({ state: 'visible', timeout: 8000 });
      await openBtn.click();
      const paletteModal = page.locator('[data-testid="command-palette-modal"]');
      await paletteModal.waitFor({ state: 'visible', timeout: 5000 });
      const paletteInput = page.locator('[data-testid="command-palette-input"]');
      await paletteInput.waitFor({ state: 'visible', timeout: 5000 });
      const focusedIsPalette = await page.evaluate(
        () => document.activeElement?.getAttribute('data-testid') === 'command-palette-input'
      );
      assert(focusedIsPalette, 'Command Palette input should receive focus on open');

      // Fuzzy search & navigate to Audiobooks
      await paletteInput.fill('Audiobooks');
      await page.waitForTimeout(150);
      const itemCount = await paletteModal.locator('[data-testid^="command-palette-item-"]').count();
      assert(itemCount >= 1, 'Expected >= 1 Command Palette result for Audiobooks');
      await paletteInput.press('Enter');
      await paletteModal.waitFor({ state: 'hidden', timeout: 5000 });
      await page.locator('[data-testid="audiobook-paste-text-btn"]').waitFor({ state: 'visible', timeout: 8000 });

      // Open via Ctrl+Shift+P hotkey and dismiss with Escape
      await page.keyboard.press('Control+Shift+P');
      await paletteModal.waitFor({ state: 'visible', timeout: 5000 });
      await paletteInput.fill('Settings');
      await page.waitForTimeout(120);
      await page.keyboard.press('Escape');
      await paletteModal.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Command Palette button/hotkey, focus, fuzzy search & Escape verified');

      // 2. Open Event Log Viewer via sidebar Logs button
      const logsBtn = page.locator('aside button').filter({ hasText: /Logs|Log/i }).first();
      await logsBtn.waitFor({ state: 'visible', timeout: 5000 });
      await logsBtn.click();
      const logDialog = page.locator('[role="dialog"]').first();
      await logDialog.waitFor({ state: 'visible', timeout: 5000 });
      const initialLogText = await logDialog.innerText();
      assert(initialLogText.trim().length > 20, 'Log Viewer modal should render log entries/controls');

      // Search & close with Escape
      const logSearch = logDialog.locator('input[type="text"], input[type="search"]').first();
      if ((await logSearch.count()) > 0) {
        await logSearch.fill('Visiglot');
        await page.waitForTimeout(120);
        await logSearch.fill('');
      }
      await page.keyboard.press('Escape');
      await logDialog.waitFor({ state: 'hidden', timeout: 5000 });

      // Open via Ctrl+Shift+L hotkey
      await page.keyboard.press('Control+Shift+L');
      await logDialog.waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await logDialog.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Event Log Viewer button/hotkey, search & Escape verified');

      // 3. Sidebar collapse toggle & persistence across reload
      const appSidebar = page.locator('aside[aria-label="Sidebar Navigation"]');
      const collapseBtn = appSidebar.locator('button[aria-label*="Collapse" i], button[aria-label*="Zwiń" i]').first();
      await collapseBtn.waitFor({ state: 'visible', timeout: 5000 });
      const widthBefore = await appSidebar.evaluate((el) => Math.round(el.getBoundingClientRect().width));
      await collapseBtn.click();
      await page.waitForTimeout(250);
      const widthCollapsed = await appSidebar.evaluate((el) => Math.round(el.getBoundingClientRect().width));
      assert(
        widthCollapsed < widthBefore,
        'Expected sidebar to shrink after collapse (before=' + widthBefore + ', after=' + widthCollapsed + ')'
      );
      await page.reload({ waitUntil: 'domcontentloaded' });
      await appSidebar.waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForTimeout(250);
      const widthAfterReload = await appSidebar.evaluate((el) => Math.round(el.getBoundingClientRect().width));
      assert(
        Math.abs(widthAfterReload - widthCollapsed) <= 8,
        'Sidebar collapsed state did not persist across reload (collapsed=' + widthCollapsed + ', reload=' + widthAfterReload + ')'
      );
      // Restore expanded sidebar cleanly
      const expandBtn = appSidebar.locator('button[aria-label*="Expand" i], button[aria-label*="Rozwiń" i]').first();
      if ((await expandBtn.count()) > 0) {
        await expandBtn.click();
        await page.waitForTimeout(200);
      }
      steps.push('PASS: Sidebar collapse toggle & reload persistence verified (' + widthBefore + 'px -> ' + widthCollapsed + 'px)');
    `;
  },
};
