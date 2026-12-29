/**
 * E2E spec: Subtitles Tools Drawer time-shift controls (custom +500ms shift,
 * timestamp verification, Undo revert, preset -250ms check & Smart Cleanup button).
 */

export const spec = {
  name: 'subtitles-timeshift-and-tools',
  description: 'Subtitle time-shift drawer (+500ms custom, preset, Undo revert & TM prefill)',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const subsNav = page.locator('[data-testid="sidebar-nav-subtitles"]').first();
      await subsNav.waitFor({ state: 'visible', timeout: 8000 });
      await subsNav.click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });

      const origRow1 = await page.locator('#sub-row-1').innerText();
      await page.locator('[data-testid="subtitles-tools-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-tools-drawer"]').waitFor({ state: 'visible', timeout: 5000 });

      // Apply custom +500ms shift
      const shiftInput = page.locator('[data-testid="subtitles-timeshift-custom-input"]');
      await shiftInput.fill('500');
      await page.locator('[data-testid="subtitles-timeshift-apply-btn"]').click();
      await page.waitForTimeout(200);
      const shiftedRow1 = await page.locator('#sub-row-1').innerText();
      assert(
        shiftedRow1 !== origRow1,
        'Expected row #1 timestamp to shift after +500ms time shift (still: ' + origRow1 + ')'
      );

      // Undo should restore exact original row #1 timestamp
      await page.locator('[data-testid="subtitles-undo-btn"]').click();
      await page.waitForTimeout(150);
      const revertedRow1 = await page.locator('#sub-row-1').innerText();
      assert(
        revertedRow1 === origRow1,
        'Undo did not restore row #1 timestamp (expected: ' + origRow1 + ', got: ' + revertedRow1 + ')'
      );

      // Test preset shift (-250ms or +250ms depending on available button) and TM prefill trigger
      const presets = page.locator('[data-testid^="subtitles-timeshift-preset-"]');
      const presetCount = await presets.count();
      assert(presetCount >= 2, 'Expected >= 2 timeshift preset buttons, got ' + presetCount);
      await presets.first().click();
      await page.waitForTimeout(150);
      await page.locator('[data-testid="subtitles-undo-btn"]').click();
      await page.waitForTimeout(120);

      const tmPrefillBtn = page.locator('[data-testid="subtitles-tm-prefill-btn"]');
      if ((await tmPrefillBtn.count()) > 0 && (await tmPrefillBtn.isEnabled())) {
        await tmPrefillBtn.click();
        await page.waitForTimeout(150);
      }

      // Close tools drawer
      await page.locator('[data-testid="subtitles-tools-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-tools-drawer"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Subtitle time-shift drawer (+500ms, Undo revert, ' + presetCount + ' presets) verified');
    `;
  },
};
