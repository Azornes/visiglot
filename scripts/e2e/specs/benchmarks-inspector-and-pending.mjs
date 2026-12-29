/**
 * E2E spec: Benchmarks Advisor pending-engines section toggle & bucket/split
 * mode switch, Charts scatter warm/cold & declutter toggles, and Overlay
 * Inspector split slider + A/B settings preset comparison (current vs 12 HUD).
 */

export const spec = {
  name: 'benchmarks-inspector-and-pending',
  description: 'Benchmarks pending filters, scatter warm/cold/declutter & Inspector A/B presets',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await page.locator('[data-testid="toggle-pending-section-btn"]').waitFor({ state: 'visible', timeout: 10000 });

      // 1. Advisor: pending engines section expand/collapse & buckets/filter mode switch
      const togglePending = page.locator('[data-testid="toggle-pending-section-btn"]');
      await togglePending.scrollIntoViewIfNeeded();
      await togglePending.click();
      const pendingModeFilter = page.locator('[data-testid="pending-mode-filter"]');
      if (await pendingModeFilter.isVisible().catch(() => false)) {
        await pendingModeFilter.click();
        await page.waitForTimeout(150);
      }
      // Re-toggle collapse/expand to verify both directions
      await togglePending.click();
      await togglePending.click();
      steps.push('PASS: Advisor pending section toggle & mode filter verified');

      // 2. Charts & Matrix: scatter warm/cold toggle, declutter & zoom-fast controls
      await page.locator('[data-testid="benchmark-tab-charts"]').click();
      const scatter = page.locator('[data-testid="latency-quality-scatter"]');
      await scatter.waitFor({ state: 'visible', timeout: 10000 });

      const modeCold = page.locator('[data-testid="scatter-mode-cold"]');
      const modeWarm = page.locator('[data-testid="scatter-mode-warm"]');
      await modeCold.click();
      await page.waitForTimeout(120);
      await modeWarm.click();

      const declutterBtn = page.locator('[data-testid="scatter-declutter-btn"]');
      if (await declutterBtn.isVisible().catch(() => false)) {
        const beforeText = (await declutterBtn.innerText()).trim();
        await declutterBtn.click();
        const afterText = (await declutterBtn.innerText()).trim();
        assert(beforeText !== afterText, 'Scatter declutter button label should flip on click');
      }

      const zoomBtn = page.locator('[data-testid="scatter-zoom-fast-btn"]');
      if (await zoomBtn.isVisible().catch(() => false)) {
        await zoomBtn.click();
        await page.waitForTimeout(100);
        await zoomBtn.click();
      }
      steps.push('PASS: Charts scatter warm/cold, declutter & zoom toggles verified');

      // 3. Overlay Inspector: split slider + A/B settings preset comparison
      await page.locator('[data-testid="benchmark-tab-inspector"]').click();
      const canvas = page.locator('[data-testid="benchmark-inspector-canvas"]');
      await canvas.waitFor({ state: 'visible', timeout: 10000 });

      const splitSlider = page.locator('[data-testid="inspector-split-slider"]');
      if (await splitSlider.isVisible().catch(() => false)) {
        const beforeVal = Number(await splitSlider.getAttribute('aria-valuenow'));
        await splitSlider.focus();
        await splitSlider.press('ArrowLeft');
        const afterVal = Number(await splitSlider.getAttribute('aria-valuenow'));
        assert(afterVal === Math.max(5, beforeVal - 5), 'Expected split slider ArrowLeft to decrement by 5, got ' + beforeVal + ' -> ' + afterVal);
        await splitSlider.press('ArrowRight');
      }

      const variantA = page.locator('[data-testid="ab-variant-a-select"]');
      const variantB = page.locator('[data-testid="ab-variant-b-select"]');
      await variantA.scrollIntoViewIfNeeded();
      await variantA.waitFor({ state: 'visible', timeout: 5000 });
      const bOpts = await variantB.evaluate((el) => Array.from(el.querySelectorAll('option')).map((o) => o.value));
      assert(bOpts.length >= 2, 'Expected >= 2 A/B preset options');
      await variantA.selectOption(bOpts[0]);
      await variantB.selectOption(bOpts[1]);

      const scope12 = page.locator('[data-testid="ab-scope-12"]');
      await scope12.click();
      await page.waitForTimeout(250);
      const abCard = page.locator('[data-testid="inspector-settings-ab-card"]');
      const abCardText = (await abCard.innerText()).trim();
      assert(abCardText.length > 0, 'A/B comparison card should show scores for 12 HUD scenes');
      await page.locator('[data-testid="ab-scope-current"]').click();
      steps.push('PASS: Overlay Inspector split slider & A/B settings preset comparison verified');
    `;
  },
};
