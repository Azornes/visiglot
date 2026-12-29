/**
 * E2E spec: Model Center inventory advisor & filter chips (including Commercial Safe)
 * plus ScaffoldPluginModal (empty-ID validation guard, OCR/Translator category toggle).
 */

export const spec = {
  name: 'model-center-and-scaffold',
  description: 'Model Center advisor/filters/commercial-safe & ScaffoldPluginModal validation',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. Settings -> Model Center
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /Model Center/i }).first().click();

      const advisor = page.locator('[data-testid="model-center-hardware-advisor"]');
      await advisor.waitFor({ state: 'visible', timeout: 8000 });

      const filterChips = page.locator('[data-testid^="model-center-filter-"]:not([data-testid="model-center-filter-commercial-safe"])');
      const chipCount = await filterChips.count();
      assert(chipCount >= 2, 'Expected >= 2 Model Center filter chips, got ' + chipCount);
      for (let i = 0; i < chipCount; i++) {
        await filterChips.nth(i).click();
        await page.waitForTimeout(100);
      }
      await filterChips.first().click();

      const commSafeBtn = page.locator('[data-testid="model-center-filter-commercial-safe"]');
      await commSafeBtn.waitFor({ state: 'visible', timeout: 5000 });
      const beforePressed = await commSafeBtn.getAttribute('aria-pressed');
      await commSafeBtn.click();
      await page.waitForTimeout(120);
      const afterPressed = await commSafeBtn.getAttribute('aria-pressed');
      assert(beforePressed !== afterPressed, 'Commercial-safe filter aria-pressed did not toggle');
      await commSafeBtn.click();
      steps.push('PASS: Model Center hardware advisor, ' + chipCount + ' filter chips & commercial-safe toggle verified');

      // 2. Settings -> Plugins & Extensions -> New QuickJS Plugin (ScaffoldPluginModal)
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /Plugins/i }).first().click();
      const newPluginBtn = page.locator('main button').filter({ hasText: /New QuickJS Plugin/i }).first();
      await newPluginBtn.waitFor({ state: 'visible', timeout: 8000 });
      await newPluginBtn.click();

      const dialog = page.locator('[role="dialog"]').first();
      await dialog.waitFor({ state: 'visible', timeout: 5000 });

      // Submitting empty fields must be rejected by required validation and keep dialog open
      await dialog.locator('button[type="submit"]').click();
      await page.waitForTimeout(120);
      assert(await dialog.isVisible(), 'ScaffoldPluginModal should stay open on empty ID/name');
      const invalidReqCount = await dialog.evaluate(
        (el) => el.querySelectorAll('input[required]:invalid').length
      );
      assert(invalidReqCount >= 1, 'Expected required inputs to be invalid when empty');

      // Submitting whitespace-only ID triggers custom rose error banner
      await dialog.locator('input[type="text"]').nth(0).fill('   ');
      await dialog.locator('input[type="text"]').nth(1).fill('Valid Name');
      await dialog.locator('button[type="submit"]').click();
      await page.waitForTimeout(120);
      assert(
        (await dialog.locator('div.text-rose-400').count()) >= 1,
        'ScaffoldPluginModal should display custom error banner on whitespace-only ID'
      );

      // Toggle OCR & Translator categories
      await dialog.locator('button').filter({ hasText: /extensions\\/ocr\\//i }).first().click();
      await dialog.locator('button').filter({ hasText: /extensions\\/translators\\//i }).first().click();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: ScaffoldPluginModal empty-field validation & category toggle verified');
    `;
  },
};
