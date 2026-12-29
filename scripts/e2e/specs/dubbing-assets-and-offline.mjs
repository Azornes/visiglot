/**
 * E2E spec: Dubbing Assets & Stem Separation modal (5.1 FC, M&E, speaker sep,
 * Overtone restore, speaker similarity), Settings -> General Offline mode toggle
 * with reload persistence, Live MCP bridge control check, and About Onboarding
 * Setup Wizard + What's New modals.
 */

export const spec = {
  name: 'dubbing-assets-and-offline',
  description: 'Dubbing Assets/Stem modal, Offline mode persistence & Onboarding/WhatsNew modals',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. Subtitles -> Dubbing Studio -> QA & Timing -> Assets & Stem Separation modal
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });

      await page.locator('[data-testid="subtitles-dubbing-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-dubbing-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      const qaMenuBtn = page.locator('[data-testid="subtitles-dubbing-panel"] button').filter({ hasText: /^QA & Timing$/i }).first();
      await qaMenuBtn.click();
      const assetsMenuBtn = page.locator('[data-testid="subtitles-dubbing-panel"] button').filter({ hasText: /^Assets$/i }).first();
      await assetsMenuBtn.waitFor({ state: 'visible', timeout: 5000 });
      await assetsMenuBtn.click();

      await page.locator('[data-testid="dubbing-media-sep-model-select"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="dubbing-separate-media-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="dubbing-separate-speakers-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="dubbing-extract-center-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="dubbing-overtone-restore-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="dubbing-speaker-similarity-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="dubbing-media-sep-model-select"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Dubbing Assets & Stem Separation modal controls verified');

      // 2. Settings -> General: Offline mode toggle persistence & Live MCP bridge button
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /^General$/i }).first().click();

      const offlineToggleWrap = page.locator('[data-testid="settings-offline-mode-toggle"]');
      await offlineToggleWrap.waitFor({ state: 'visible', timeout: 5000 });
      const offlineInput = offlineToggleWrap.locator('input[role="switch"], input[type="checkbox"]').first();
      const offlineClickTarget = offlineToggleWrap.locator('label').first();
      const beforeOffline = await offlineInput.evaluate((el) =>
        el.getAttribute('aria-checked') === 'true' || el.checked === true
      );
      await offlineClickTarget.click();
      await page.waitForTimeout(200);
      const afterOffline = await offlineInput.evaluate((el) =>
        el.getAttribute('aria-checked') === 'true' || el.checked === true
      );
      assert(afterOffline !== beforeOffline, 'Offline mode switch did not toggle');
      await page.locator('main button.btn-primary:visible').filter({ hasText: /Save|Zapisz/i }).first().click();
      await page.waitForTimeout(300);

      await page.locator('[data-testid="settings-live-mcp-toggle-btn"]').waitFor({ state: 'visible', timeout: 5000 });

      // Reload & confirm Offline mode persisted
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /^General$/i }).first().click();
      await offlineToggleWrap.waitFor({ state: 'visible', timeout: 5000 });
      const persistedOffline = await offlineToggleWrap.locator('input[role="switch"], input[type="checkbox"]').first().evaluate((el) =>
        el.getAttribute('aria-checked') === 'true' || el.checked === true
      );
      assert(persistedOffline === afterOffline, 'Offline mode did not persist across reload');
      // Restore original Offline mode state and save
      await offlineToggleWrap.locator('label').first().click();
      await page.waitForTimeout(150);
      await page.locator('main button.btn-primary:visible').filter({ hasText: /Save|Zapisz/i }).first().click();
      await page.waitForTimeout(250);
      steps.push('PASS: Offline mode reload persistence & Live MCP bridge control verified');

      // 3. Settings -> About: Onboarding Setup Wizard (3 steps) & What's New modal
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /^About$/i }).first().click();
      await page.locator('[data-testid="about-setup-wizard-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="about-setup-wizard-btn"]').click();
      const onboarding = page.locator('[data-testid="onboarding-modal"]');
      await onboarding.waitFor({ state: 'visible', timeout: 5000 });
      await onboarding.locator('button').filter({ hasText: /Next/i }).first().click();
      await page.waitForTimeout(100);
      await onboarding.locator('button').filter({ hasText: /Next/i }).first().click();
      await page.waitForTimeout(100);
      await page.keyboard.press('Escape');
      await onboarding.waitFor({ state: 'hidden', timeout: 5000 });

      await page.locator('[data-testid="about-whats-new-btn"]').click();
      const whatsNew = page.locator('[data-testid="whats-new-modal"]');
      await whatsNew.waitFor({ state: 'visible', timeout: 5000 });
      const highlightCount = await whatsNew.locator('li').count();
      assert(highlightCount >= 5, 'Expected >= 5 What\\'s New highlights, got ' + highlightCount);
      await page.keyboard.press('Escape');
      await whatsNew.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Onboarding Setup Wizard (3 steps) & What\\'s New modal (' + highlightCount + ' items) verified');
    `;
  },
};
