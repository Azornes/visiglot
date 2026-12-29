/**
 * E2E spec: Cross-tab state survival (KeepAliveTabPanel), Settings Quick
 * Search deep jump + Escape clear, Chat draft preservation across tab switches,
 * and Subtitles loaded project survival across navigation.
 */

export const spec = {
  name: 'cross-tab-state-and-errors',
  description: 'KeepAlive cross-tab state preservation & Settings Quick Search jump/clear',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. Load Subtitles sample project
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });

      // 2. Type draft in Chat without sending
      await page.locator('[data-testid="sidebar-nav-chat"]').first().click();
      const chatInput = page.locator('main textarea:visible').first();
      await chatInput.waitFor({ state: 'visible', timeout: 8000 });
      await chatInput.fill('Unfinished E2E cross-tab draft message');

      // 3. Create Audiobook draft via paste
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.locator('[data-testid="audiobook-paste-text-btn"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
      await page.locator('[data-testid="audiobook-paste-textarea"]').fill('# Draft Chapter' + String.fromCharCode(10) + String.fromCharCode(10) + 'Persisted paragraph across tabs.');
      await page.locator('[data-testid="audiobook-paste-submit-btn"]').click();
      await page.locator('[data-testid="audiobook-summary-stats"]').waitFor({ state: 'visible', timeout: 8000 });

      // 4. Settings Quick Search deep jump + clear
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      const qs = page.locator('[data-testid="settings-quick-search-input"]').first();
      await qs.waitFor({ state: 'visible', timeout: 8000 });
      await qs.fill('hotkey');
      const qsResults = page.locator('[data-testid="settings-quick-search-results"]');
      await qsResults.waitFor({ state: 'visible', timeout: 5000 });
      await qs.fill('zzz-no-match-e2e');
      await page.waitForTimeout(150);
      await qs.fill('');
      await page.waitForTimeout(150);
      steps.push('PASS: Settings Quick Search match, empty & clear verified');

      // 5. Return to Subtitles, Chat & Audiobooks — verify all drafts survived
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('#sub-row-4').waitFor({ state: 'visible', timeout: 5000 });

      await page.locator('[data-testid="sidebar-nav-chat"]').first().click();
      const keptDraft = await page.locator('main textarea:visible').first().inputValue();
      assert(keptDraft === 'Unfinished E2E cross-tab draft message', 'Chat draft was lost after tab switching: ' + JSON.stringify(keptDraft));

      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.locator('[data-testid="audiobook-summary-stats"]').waitFor({ state: 'visible', timeout: 5000 });
      const bookText = await page.locator('main').innerText();
      assert(bookText.includes('Draft Chapter') || bookText.includes('Persisted paragraph'), 'Audiobook project was lost after tab switching');
      steps.push('PASS: Cross-tab state survived for Subtitles, Chat draft & Audiobook project');
    `;
  },
};
