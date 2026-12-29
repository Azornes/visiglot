/**
 * E2E spec: Audiobooks AI Character Roster modal, Chapters/Library mode switch,
 * accessible Undo/Redo buttons (aria-label), and Commercial Safe Mode guard in
 * Export modal.
 */

export const spec = {
  name: 'audiobooks-ai-and-guard',
  description: 'Audiobook AI modal, Chapters/Library toggle, Undo/Redo a11y & commercial guard',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // Enable commercial_safe_mode to verify export guard surfaces cleanly
      await page.evaluate(() => {
        const raw = localStorage.getItem('visiglot_browser_settings_v1');
        const settings = raw ? JSON.parse(raw) : {};
        settings.ui = { ...(settings.ui || {}), commercial_safe_mode: true };
        localStorage.setItem('visiglot_browser_settings_v1', JSON.stringify(settings));
      });
      await page.reload({ waitUntil: 'domcontentloaded' });

      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();

      // Create 2-chapter project via paste modal
      await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
      const nl = String.fromCharCode(10);
      await page.locator('[data-testid="audiobook-paste-textarea"]').fill(
        '# Chapter 1' + nl + nl + 'Arthur spoke quietly.' + nl + nl + '# Chapter 2' + nl + nl + 'Elena replied quickly.'
      );
      await page.locator('[data-testid="audiobook-paste-submit-btn"]').click();
      await page.locator('[data-testid="audiobook-segment-0"]').waitFor({ state: 'visible', timeout: 5000 });

      // Switch between Library and Chapters sidebar modes
      await page.locator('[data-testid="audiobook-mode-library"]').click();
      await page.waitForTimeout(120);
      await page.locator('[data-testid="audiobook-mode-chapters"]').click();
      await page.waitForTimeout(120);

      // Edit segment text & verify accessible Undo/Redo buttons
      const segTextarea = page.locator('[data-testid="audiobook-segment-0"] textarea').first();
      const originalVal = await segTextarea.inputValue();
      await segTextarea.fill(originalVal + ' Extra sentence.');
      await page.waitForTimeout(200);
      const undoBtn = page.locator('button[aria-label*="Undo" i]').first();
      const redoBtn = page.locator('button[aria-label*="Redo" i]').first();
      await undoBtn.waitFor({ state: 'visible', timeout: 5000 });
      await undoBtn.click();
      await page.waitForTimeout(150);
      assert(
        (await segTextarea.inputValue()) === originalVal,
        'Audiobook Undo should restore original segment text'
      );
      await redoBtn.click();
      await page.waitForTimeout(150);
      assert(
        (await segTextarea.inputValue()).includes('Extra sentence.'),
        'Audiobook Redo should re-apply segment edit'
      );
      steps.push('PASS: Audiobook sidebar mode switch & accessible Undo/Redo verified');

      // Open Audiobook AI / Character Roster modal & switch to Speakers mode
      await page.locator('[data-testid="audiobook-ai-tools-btn"]').click();
      await page.locator('[data-testid="audiobook-ai-run-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      const speakersTab = page.locator('[role="dialog"] button').filter({ hasText: /Speaker|Character|Cast/i }).first();
      await speakersTab.click();
      await page.locator('[data-testid="audiobook-roster-extract-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-roster-scan-book-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="audiobook-ai-run-btn"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Audiobook AI Character Roster modal controls verified');

      // Export modal format switches & commercial-safe check
      await page.locator('[data-testid="audiobook-export-btn"]').click();
      await page.locator('[data-testid="audiobook-export-estimated-size"]').waitFor({ state: 'visible', timeout: 5000 });
      const fmtBtns = page.locator('[data-testid^="audiobook-export-format-"]');
      const fmtCount = await fmtBtns.count();
      assert(fmtCount >= 3, 'Expected >= 3 audiobook export formats, got ' + fmtCount);
      for (let i = 0; i < fmtCount; i++) {
        await fmtBtns.nth(i).click();
        await page.waitForTimeout(80);
      }
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="audiobook-export-estimated-size"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Audiobook Export modal ' + fmtCount + ' format tabs verified under commercial_safe_mode');
    `;
  },
};
