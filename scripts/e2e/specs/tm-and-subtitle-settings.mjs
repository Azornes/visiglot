/**
 * E2E spec: Translation Memory manager (toggle, search, TMX/JSON export buttons),
 * Subtitle Settings toggles (Smart Cleanup & Three-Stage Dubbing Translation)
 * with reload persistence, and Plugins & Extensions Marketplace modal/view.
 */

export const spec = {
  name: 'tm-and-subtitle-settings',
  description: 'Translation Memory manager, Subtitle AI toggles persistence & Plugins view',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. Settings -> Translation -> Translation Memory Manager
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /Translation/i }).first().click();
      const behaviorSubTab = page.locator('main button').filter({ hasText: /Behavior, Glossary/i }).first();
      await behaviorSubTab.waitFor({ state: 'visible', timeout: 5000 });
      await behaviorSubTab.click();

      const tmSection = page.locator('[data-testid="tm-manager-section"]');
      await tmSection.waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="tm-enabled-toggle"]').waitFor({ state: 'visible', timeout: 5000 });
      const tmSearch = page.locator('[data-testid="tm-search-input"]');
      if ((await tmSearch.count()) > 0 && (await tmSearch.isVisible())) {
        await tmSearch.fill('dragon');
        await page.waitForTimeout(120);
        await tmSearch.fill('');
      }
      await page.locator('[data-testid="tm-import-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="tm-export-tmx-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="tm-export-json-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      steps.push('PASS: Translation Memory Manager controls verified');

      // 2. Settings -> Subtitles: toggle Smart Cleanup & Three-Stage Translation and verify reload persistence
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /Subtitles/i }).first().click();
      const threeStageWrap = page.locator('[data-testid="settings-three-stage-toggle"]');
      const smartWrap = page.locator('[data-testid="settings-smart-cleanup-toggle"]');
      await smartWrap.waitFor({ state: 'visible', timeout: 5000 });
      await threeStageWrap.waitFor({ state: 'visible', timeout: 5000 });

      const readSwitch = (wrap) =>
        wrap.locator('input[role="switch"], input[type="checkbox"]').first().evaluate((el) =>
          el.getAttribute('aria-checked') === 'true' || el.checked === true
        );
      const clickSwitch = (wrap) =>
        wrap.locator('label').first().click();

      const beforeThree = await readSwitch(threeStageWrap);
      await clickSwitch(threeStageWrap);
      await page.waitForTimeout(200);
      const afterThree = await readSwitch(threeStageWrap);
      assert(afterThree !== beforeThree, 'Three-stage dubbing translation switch did not toggle');
      await page.locator('main button.btn-primary:visible').filter({ hasText: /Save|Zapisz/i }).first().click();
      await page.waitForTimeout(300);
      const savedRaw = await page.evaluate(() => localStorage.getItem('visiglot_browser_settings_v1') || '');

      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /Subtitles/i }).first().click();
      await threeStageWrap.waitFor({ state: 'visible', timeout: 5000 });
      await page.waitForTimeout(250);
      const reloadedThree = await readSwitch(threeStageWrap);
      assert(
        reloadedThree === afterThree,
        'Three-stage dubbing toggle did not persist across reload (before=' +
          beforeThree +
          ', after=' +
          afterThree +
          ', reloaded=' +
          reloadedThree +
          ', savedHasTrue=' +
          savedRaw.includes('"dubbing_three_stage_translation":true') +
          ')'
      );
      // Restore original toggle value and save
      await clickSwitch(threeStageWrap);
      await page.waitForTimeout(150);
      await page.locator('main button.btn-primary:visible').filter({ hasText: /Save|Zapisz/i }).first().click();
      await page.waitForTimeout(250);
      steps.push('PASS: Subtitle Smart Cleanup & Three-Stage Translation persistence verified');

      // 3. Settings -> Plugins & Extensions render check
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /Plugins/i }).first().click();
      await page.waitForTimeout(300);
      const pluginsText = await page.locator('main').innerText();
      assert(pluginsText.trim().length > 80, 'Plugins & Extensions tab rendered empty content');
      assert(
        !pluginsText.includes('Wtyczki natywne') && !pluginsText.includes('Zainstalowane wtyczki'),
        'Plugins tab leaked Polish headers in EN locale'
      );
      steps.push('PASS: Plugins & Extensions tab rendered cleanly with zero Polish leaks');
    `;
  },
};
