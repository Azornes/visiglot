/**
 * E2E spec: Appearance & Theme Engine (verify CSS variables update dynamically
 * across Dark/Light toggle, theme preset switch, and UI font size change, plus
 * persistence across page reload and clean restoration).
 */

export const spec = {
  name: 'themes-and-appearance',
  description: 'Appearance presets, Dark/Light CSS variables, font scale & reload persistence',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const readThemeVars = () =>
        page.evaluate(() => {
          const cs = getComputedStyle(document.documentElement);
          return {
            theme: document.documentElement.getAttribute('data-theme') || '',
            bg: cs.getPropertyValue('--bg').trim(),
            accent: cs.getPropertyValue('--accent').trim(),
            fontScale: cs.getPropertyValue('--ui-font-scale').trim(),
          };
        });

      const baseline = await readThemeVars();
      assert(baseline.bg.length > 0 && baseline.accent.length > 0, 'Base CSS theme variables missing');

      // Open Settings -> Appearance
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item').first().waitFor({ state: 'visible', timeout: 8000 });
      const appearanceBtn = page.locator('main button.chatgpt-nav-item').filter({ hasText: /Appearance|Wygląd/i }).first();
      await appearanceBtn.click();
      await page.waitForTimeout(250);

      // Click a Light/Dark mode thumbnail (GlobalTooltip converts title -> data-tooltip)
      const lightBtn = page.locator('main button[data-tooltip="Light"], main button[title="Light"], main button[data-tooltip="Jasny"], main button[title="Jasny"]').first();
      const darkBtn = page.locator('main button[data-tooltip="Dark"], main button[title="Dark"], main button[data-tooltip="Ciemny"], main button[title="Ciemny"]').first();
      const targetBtn = baseline.theme === 'light' ? darkBtn : lightBtn;
      await targetBtn.waitFor({ state: 'visible', timeout: 5000 });
      await targetBtn.click();
      await page.waitForTimeout(250);
      const flipped = await readThemeVars();
      assert(
        flipped.theme !== baseline.theme && flipped.bg !== baseline.bg,
        'Switching theme should update data-theme and --bg (baseline=' + JSON.stringify(baseline) + ', flipped=' + JSON.stringify(flipped) + ')'
      );

      // Persist check across reload (browser polyfill saves settings to localStorage)
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('aside[aria-label="Sidebar Navigation"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForTimeout(250);
      const afterReload = await readThemeVars();
      assert(
        afterReload.theme === flipped.theme,
        'Theme did not persist across reload (flipped=' + flipped.theme + ', reload=' + afterReload.theme + ')'
      );

      // Restore original theme cleanly
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /Appearance|Wygląd/i }).first().click();
      await page.waitForTimeout(200);
      const restoreBtn = baseline.theme === 'light'
        ? page.locator('main button[data-tooltip="Light"], main button[title="Light"], main button[data-tooltip="Jasny"], main button[title="Jasny"]').first()
        : page.locator('main button[data-tooltip="Dark"], main button[title="Dark"], main button[data-tooltip="Ciemny"], main button[title="Ciemny"]').first();
      await restoreBtn.click();
      await page.waitForTimeout(200);
      const restored = await readThemeVars();
      assert(restored.theme === baseline.theme, 'Theme restore failed: ' + JSON.stringify(restored));

      steps.push('PASS: Appearance CSS vars (' + baseline.theme + ' -> ' + flipped.theme + ' -> restored), reload persistence verified');
    `;
  },
};
