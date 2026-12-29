/**
 * E2E spec: Benchmarks interactive workflows across all 4 sub-tabs:
 *   - Advisor (use-case scenario chips, free/offline filter, clones toggle, methodology toggle)
 *   - Charts & Task Matrix (OCR/Translator mode, Simple/Expert view, Heatmap toggle)
 *   - Overlay & Ghosting Inspector (scene switch, layer mode, split compare, WCAG KPI, canvas)
 *   - Live Runner & Corpus tab load check
 */

export const spec = {
  name: 'benchmarks-interactive',
  description: 'Benchmarks Advisor chips/clones, Charts Matrix, Overlay Inspector canvas & Live Runner',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const benchNav = page.locator('[data-testid="sidebar-nav-benchmarks"]').first();
      await benchNav.waitFor({ state: 'visible', timeout: 8000 });
      await benchNav.click();
      await page.locator('[data-testid="tested-podium-grid"]').waitFor({ state: 'visible', timeout: 8000 });

      // 1. Advisor sub-tab: methodology toggle, scenario chips, free/offline filter & clones toggle
      await page.locator('[data-testid="toggle-methodology-btn"]').click();
      await page.locator('[data-testid="methodology-details"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="toggle-methodology-btn"]').click();
      await page.locator('[data-testid="methodology-details"]').waitFor({ state: 'hidden', timeout: 5000 });

      const useCaseChips = page.locator('[data-testid^="usecase-btn-"]');
      const chipCount = await useCaseChips.count();
      assert(chipCount >= 3, 'Expected >= 3 compact scenario chips in AdvisorTab, got ' + chipCount);
      await useCaseChips.nth(1).click();
      await page.waitForTimeout(150);
      await useCaseChips.nth(0).click();

      const freeFilter = page.locator('[data-testid="advisor-free-offline-filter"]');
      await freeFilter.waitFor({ state: 'visible', timeout: 5000 });
      await freeFilter.click();
      await page.waitForTimeout(150);
      await freeFilter.click();

      const clonesBtn = page.locator('[data-testid="toggle-translator-clones-btn"]');
      if ((await clonesBtn.count()) > 0) {
        const beforeText = await page.locator('[data-testid="tested-translator-column"]').innerText();
        await clonesBtn.click();
        await page.waitForTimeout(150);
        const afterText = await page.locator('[data-testid="tested-translator-column"]').innerText();
        assert(afterText.length > 0 && beforeText.length > 0, 'Translator podium should remain populated when toggling clones');
        await clonesBtn.click();
      }
      steps.push('PASS: Benchmark Advisor methodology, ' + chipCount + ' scenario chips, filter & clones toggle verified');

      // 2. Charts & Task Matrix sub-tab
      await page.locator('[data-testid="benchmark-tab-charts"]').click();
      await page.locator('[data-testid="matrix-mode-ocr"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="matrix-mode-translator"]').click();
      await page.waitForTimeout(150);
      await page.locator('[data-testid="matrix-mode-ocr"]').click();
      await page.locator('[data-testid="matrix-view-expert"]').click();
      await page.waitForTimeout(150);
      await page.locator('[data-testid="matrix-view-simple"]').click();
      await page.locator('[data-testid="toggle-heatmap-btn"]').click();
      await page.locator('[data-testid="benchmark-heatmap-panel"]').waitFor({ state: 'hidden', timeout: 5000 });
      await page.locator('[data-testid="toggle-heatmap-btn"]').click();
      await page.locator('[data-testid="benchmark-heatmap-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      steps.push('PASS: Benchmark Charts & Matrix modes, views & heatmap verified');

      // 3. Overlay & Ghosting Inspector sub-tab (canvas + KPIs + split compare)
      await page.locator('[data-testid="benchmark-tab-inspector"]').click();
      await page.locator('[data-testid="inspector-scene-select"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="metric-overall-visual"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="metric-wcag-ratio"]').waitFor({ state: 'visible', timeout: 5000 });
      const canvasRect = await page.locator('main canvas').first().evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { width: Math.round(r.width), height: Math.round(r.height) };
      });
      assert(
        canvasRect.width >= 200 && canvasRect.height >= 120,
        'Expected Inspector canvas >= 200x120, got ' + JSON.stringify(canvasRect)
      );
      await page.locator('[data-testid="toggle-split-compare-btn"]').click();
      await page.waitForTimeout(150);
      await page.locator('[data-testid="toggle-split-compare-btn"]').click();
      const layerBtns = page.locator('[data-testid^="layer-mode-"]');
      assert((await layerBtns.count()) >= 2, 'Expected >= 2 layer mode buttons in Overlay Inspector');
      await layerBtns.nth(1).click();
      await page.waitForTimeout(150);
      await layerBtns.nth(0).click();
      steps.push('PASS: Overlay Inspector canvas (' + canvasRect.width + 'x' + canvasRect.height + '), KPIs, split & layers verified');

      // 4. Live Runner & Corpus sub-tab render check
      await page.locator('[data-testid="benchmark-tab-runner"]').click();
      await page.waitForTimeout(350);
      const runnerText = await page.locator('main').innerText();
      assert(runnerText.trim().length > 40, 'Live Runner tab rendered empty content');
      await page.locator('[data-testid="benchmark-tab-advisor"]').click();
      await page.locator('[data-testid="tested-podium-grid"]').waitFor({ state: 'visible', timeout: 5000 });
      steps.push('PASS: Live Runner tab rendered cleanly & returned to Advisor');
    `;
  },
};
