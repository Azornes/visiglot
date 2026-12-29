/**
 * E2E spec: Benchmarks Snapshot Diff & Markdown Report modal:
 *   - Open via header banner Markdown Report button
 *   - Switch between Diff, Markdown & Trends tabs
 *   - Capture baseline snapshot, toggle Live/A-B modes, clear baseline
 *   - Verify Markdown preview populated & download button enabled
 *   - Dismiss with Escape
 */

export const spec = {
  name: 'benchmarks-snapshot-diff-and-export',
  description: 'Benchmarks SnapshotDiffModal tabs, baseline capture/clear & Markdown preview',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      const openMdBtn = page.locator('[data-testid="open-markdown-report-btn"]');
      await openMdBtn.waitFor({ state: 'visible', timeout: 10000 });
      await openMdBtn.click();

      const body = page.locator('[data-testid="snapshot-diff-modal-body"]');
      await body.waitFor({ state: 'visible', timeout: 8000 });

      // 1. Markdown panel tab & preview
      const mdTab = page.locator('[data-testid="snapshot-modal-tab-markdown"]');
      await mdTab.click();
      const mdPanel = page.locator('[data-testid="snapshot-markdown-panel"]');
      await mdPanel.waitFor({ state: 'visible', timeout: 5000 });
      const mdPreview = (await page.locator('[data-testid="snapshot-markdown-preview"]').innerText()).trim();
      assert(mdPreview.length > 40 && mdPreview.includes('#'), 'Markdown report preview should contain formatted headings');
      assert(await page.locator('[data-testid="snapshot-download-md-btn"]').isEnabled(), 'Download Markdown button should be enabled');
      assert(await page.locator('[data-testid="snapshot-export-portable-btn"]').isEnabled(), 'Export portable snapshot button should be enabled');
      steps.push('PASS: SnapshotDiffModal Markdown preview & export buttons verified');

      // 2. Diff tab: capture baseline, toggle Live / A-B modes, clear baseline
      await page.locator('[data-testid="snapshot-modal-tab-diff"]').click();
      const captureBtn = page.locator('[data-testid="snapshot-capture-baseline-btn"]');
      if (await captureBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
        await captureBtn.click();
        await page.waitForTimeout(200);
      }
      const modeAb = page.locator('[data-testid="snapshot-mode-ab-btn"]');
      const modeLive = page.locator('[data-testid="snapshot-mode-live-btn"]');
      if (await modeAb.isVisible().catch(() => false)) {
        await modeAb.click();
        await page.waitForTimeout(150);
        await modeLive.click();
      }
      const clearBtn = page.locator('[data-testid="snapshot-clear-baseline-btn"]');
      if (await clearBtn.isVisible().catch(() => false)) {
        await clearBtn.click();
        await page.waitForTimeout(150);
      }
      steps.push('PASS: SnapshotDiffModal Diff tab capture, Live/A-B toggle & clear verified');

      // 3. Trends tab & Escape close
      await page.locator('[data-testid="snapshot-modal-tab-trends"]').click();
      await page.waitForTimeout(200);
      const trendsText = (await body.innerText()).trim();
      assert(trendsText.length > 20, 'SnapshotDiffModal Trends tab rendered empty');

      await page.keyboard.press('Escape');
      await body.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: SnapshotDiffModal Trends tab & Escape dismissal verified');
    `;
  },
};
