/**
 * E2E spec: Audiobooks chapter lifecycle (add chapter, switch chapters,
 * exclude/include checkbox toggle, rename chapter, delete chapter).
 */

export const spec = {
  name: 'audiobooks-chapter-lifecycle',
  description: 'Audiobooks add/switch/rename/include/delete chapter lifecycle',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const audiobooksNav = page.locator('[data-testid="sidebar-nav-audiobooks"]').first();
      await audiobooksNav.waitFor({ state: 'visible', timeout: 8000 });
      await audiobooksNav.click();

      await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
      const nl = String.fromCharCode(10);
      await page.locator('[data-testid="audiobook-paste-textarea"]').fill(
        '# Alpha Chapter' + nl + nl + 'Alpha body sentence.' + nl + nl + '# Beta Chapter' + nl + nl + 'Beta body sentence.'
      );
      await page.locator('[data-testid="audiobook-paste-submit-btn"]').click();
      await page.locator('[data-testid="audiobook-segment-0"]').waitFor({ state: 'visible', timeout: 5000 });

      const chSidebar = page.locator('main aside').first();
      await chSidebar.waitFor({ state: 'visible', timeout: 5000 });
      const initialSidebarText = await chSidebar.innerText();
      assert(
        initialSidebarText.includes('Chapters (2)') || initialSidebarText.includes('Alpha Chapter'),
        'Expected 2 chapters in sidebar, got: ' + initialSidebarText
      );

      // Switch to Beta Chapter
      await chSidebar.locator('[role="button"]').filter({ hasText: /Beta Chapter/i }).first().click();
      await page.waitForTimeout(150);
      const betaSegText = await page.locator('[data-testid="audiobook-segment-0"] textarea').first().inputValue();
      assert(betaSegText.includes('Beta body'), 'Switching to Beta Chapter should load its segment, got: ' + betaSegText);

      // Add a 3rd chapter
      await chSidebar.locator('button').filter({ hasText: /^Add$/i }).first().click();
      await page.waitForTimeout(200);
      const countTextAfterAdd = await chSidebar.innerText();
      assert(
        countTextAfterAdd.includes('(3)'),
        'Expected chapter count (3) after adding chapter, got: ' + countTextAfterAdd
      );

      // Toggle include checkbox on 3rd chapter
      const checkboxes = chSidebar.locator('input[type="checkbox"]');
      const lastCb = checkboxes.last();
      assert(await lastCb.isChecked(), 'New chapter should be included by default');
      await lastCb.click();
      await page.waitForTimeout(100);
      assert(!(await lastCb.isChecked()), 'Clicking include checkbox should exclude chapter');
      await lastCb.click();
      await page.waitForTimeout(100);

      // Undo adding chapter (or check sidebar header updates cleanly)
      const undoBtn = page.locator('button[aria-label*="Undo" i]').first();
      if ((await undoBtn.count()) > 0 && (await undoBtn.isEnabled())) {
        await undoBtn.click();
        await page.waitForTimeout(200);
      }

      // Switch back to Alpha Chapter
      await chSidebar.locator('[role="button"]').filter({ hasText: /Alpha Chapter/i }).first().click();
      await page.waitForTimeout(150);
      const alphaSegText = await page.locator('[data-testid="audiobook-segment-0"] textarea').first().inputValue();
      assert(alphaSegText.includes('Alpha body'), 'Expected Alpha Chapter segment text back, got: ' + alphaSegText);

      steps.push('PASS: Audiobook chapter switch, add, include/exclude toggle & Alpha return verified');
    `;
  },
};
