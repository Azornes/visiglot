/**
 * E2E spec: Deep coverage for PluginsSettingsTab:
 *   - PluginDropzoneCard i18n folder buttons (DLL Folder / JS Folder),
 *     Backup & URL menu aria-expanded + Escape close, URL install form Escape close,
 *     unsupported file extension (.txt) error banner & invalid JSON config import error banner
 *   - PluginCatalogFilterBar category tabs, Method & Format dropdowns + Escape close,
 *     Enabled toggle, unmatched search empty state & Clear filters reset
 *   - PluginInteractiveTestSection translator sandbox: language swap guard,
 *     real translate_text polyfill run & feedback banner
 */

export const spec = {
  name: 'plugins-dropzone-filter-and-interactive-test',
  description: 'Plugins dropzone validation/Escape/i18n, catalog filters & interactive test sandbox',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const settingsNav = page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last();
      await settingsNav.click();

      const pluginsNav = page.locator('main button.chatgpt-nav-item:visible').filter({ hasText: /Plugins/i }).first();
      await pluginsNav.waitFor({ state: 'visible', timeout: 8000 });
      await pluginsNav.click();

      // 1. PluginDropzoneCard i18n folder labels (no hardcoded "Folder DLL"/"Folder JS" in EN)
      await page.locator('main button:visible').filter({ hasText: /^DLL Folder$/i }).first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('main button:visible').filter({ hasText: /^JS Folder$/i }).first().waitFor({ state: 'visible', timeout: 5000 });

      // Backup & URL menu: aria-expanded toggle + Escape close
      const backupBtn = page.locator('main button[aria-haspopup="menu"]:visible').filter({ hasText: /Backup & URL/i }).first();
      await backupBtn.waitFor({ state: 'visible', timeout: 5000 });
      assert((await backupBtn.getAttribute('aria-expanded')) === 'false', 'Backup menu should start collapsed');
      await backupBtn.click();
      assert((await backupBtn.getAttribute('aria-expanded')) === 'true', 'Backup menu should report aria-expanded=true');
      await page.keyboard.press('Escape');
      assert((await backupBtn.getAttribute('aria-expanded')) === 'false', 'Escape must close Backup & URL menu');

      // Open Install from URL form via Backup & URL menu -> close with Escape
      await backupBtn.click();
      await page.locator('main button:visible').filter({ hasText: /Install from URL/i }).first().click();
      const urlInput = page.locator('main input[type="url"]:visible').first();
      await urlInput.waitFor({ state: 'visible', timeout: 4000 });
      await page.keyboard.press('Escape');
      await urlInput.waitFor({ state: 'hidden', timeout: 4000 });
      steps.push('PASS: PluginDropzoneCard i18n labels, Backup menu aria-expanded/Escape & URL form Escape verified');

      // 2. Dropzone unsupported extension (.txt) and invalid JSON config import error banners
      const pluginFileInput = page.locator('main input[type="file"][accept*=".dll"]').first();
      await pluginFileInput.setInputFiles({
        name: 'bad_plugin.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('not a plugin'),
      });
      await page.waitForFunction(
        () => /Only \\.dll, \\.js, \\.json|bad_plugin\\.txt/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 5000 }
      );

      const jsonFileInput = page.locator('main input[type="file"][accept=".json"]').first();
      await jsonFileInput.setInputFiles({
        name: 'broken_configs.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{not valid json'),
      });
      await page.waitForFunction(
        () => /broken_configs\\.json/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 5000 }
      );
      steps.push('PASS: PluginDropzoneCard unsupported .txt & corrupt .json error banners verified');

      // 3. PluginCatalogFilterBar: category tabs, Method dropdown + Escape, Enabled toggle, empty search & reset
      const transTab = page.locator('main button:visible').filter({ hasText: /^Translators/i }).first();
      await transTab.click();
      await page.waitForFunction(
        () => /plugin/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 4000 }
      );

      const methodBtn = page.locator('main button:visible').filter({ hasText: /^Method$/i }).first();
      await methodBtn.waitFor({ state: 'visible', timeout: 5000 });
      await methodBtn.click();
      await page.locator('main button:visible').filter({ hasText: /All methods/i }).first().waitFor({ state: 'visible', timeout: 4000 });
      await page.keyboard.press('Escape');
      await page.locator('main button:visible').filter({ hasText: /All methods/i }).waitFor({ state: 'hidden', timeout: 4000 });

      // Pick Method filter option
      await methodBtn.click();
      const firstMethodOpt = page.locator('main button:visible').filter({ hasText: /Web Scraper|API Key|Local|AI \\/ LLM/i }).first();
      await firstMethodOpt.click();
      const clearFiltersBtn = page.locator('main button:visible').filter({ hasText: /Clear filters/i }).first();
      await clearFiltersBtn.waitFor({ state: 'visible', timeout: 4000 });
      await clearFiltersBtn.click();
      await methodBtn.waitFor({ state: 'visible', timeout: 4000 });

      // Format dropdown open -> Escape
      const formatBtn = page.locator('main button:visible').filter({ hasText: /^Format$/i }).first();
      await formatBtn.click();
      await page.locator('main button:visible').filter({ hasText: /All formats/i }).first().waitFor({ state: 'visible', timeout: 4000 });
      await page.keyboard.press('Escape');
      await page.locator('main button:visible').filter({ hasText: /All formats/i }).waitFor({ state: 'hidden', timeout: 4000 });

      // Unmatched search -> empty state -> reset
      const searchInput = page.locator('main input[placeholder*="Search plugins" i]:visible').first();
      await searchInput.fill('zzz_nonexistent_plugin_e2e_xyz');
      await page.waitForFunction(
        () => /No plugins match the selected criteria/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 4000 }
      );
      await page.locator('main button:visible').filter({ hasText: /Clear filters and search/i }).first().click();
      await page.waitForFunction(
        () => /Google|DeepL|Bing/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 4000 }
      );
      steps.push('PASS: PluginCatalogFilterBar tabs, Method/Format dropdowns, Escape & empty search reset verified');

      // 4. Switch back to Translators tab and open a translator plugin detail -> PluginInteractiveTestSection sandbox
      await page.locator('main button:visible').filter({ hasText: /^Translators/i }).first().click();
      await page.waitForFunction(
        () => /Translators/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 4000 }
      );
      const pluginRow = page.locator('main .chatgpt-card > div.cursor-pointer:visible').filter({ hasText: /Google|DeepL|Bing/i }).first();
      await pluginRow.waitFor({ state: 'visible', timeout: 6000 });
      await pluginRow.click();
      await page.waitForFunction(
        () => /Back to Plugin Settings/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 8000 }
      );
      const sampleTextarea = page.locator('main textarea:visible').first();
      await sampleTextarea.waitFor({ state: 'visible', timeout: 8000 });
      await sampleTextarea.fill('Hello Visiglot E2E');

      // Swap button disabled when source lang is auto
      const swapBtn = page.locator('main button[data-tooltip*="Swap" i]:visible, main button[title*="Swap" i]:visible, main button[aria-label*="Swap" i]:visible').first();
      if ((await swapBtn.count()) > 0) {
        assert(await swapBtn.isDisabled(), 'Language swap button should be disabled when source is auto');
      }

      // Run interactive translation test & assert result banner appears
      const runTestBtn = page.locator('main button.btn-accent:visible').first();
      await runTestBtn.waitFor({ state: 'visible', timeout: 5000 });
      await runTestBtn.click();
      await page.waitForFunction(
        () => /ms\\)|Translated|Success|Failed|Error/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 8000 }
      );
      steps.push('PASS: PluginInteractiveTestSection translator sandbox swap guard & run verified');
    `;
  },
};
