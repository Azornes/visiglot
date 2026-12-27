/**
 * E2E spec: Arabic (ar) RTL layout audit across Subtitles, History, Benchmarks,
 * and Settings views. Verifies dir="rtl", zero horizontal document overflow
 * (scrollWidth <= innerWidth + 2), key containers visible inside viewport bounds,
 * and clean restoration back to English (ltr).
 */

export const spec = {
  name: 'rtl-views-audit',
  description: 'Arabic (ar) RTL audit across Subtitles, History, Benchmarks & Settings',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      const assertRtlNoOverflow = async (viewName, keySelector, description) => {
        if (keySelector) {
          await page.locator(keySelector).first().waitFor({ state: 'visible', timeout: 8000 });
        }
        await page.waitForTimeout(250);
        const metrics = await page.evaluate((sel) => {
          const el = sel ? document.querySelector(sel) : null;
          const rect = el ? el.getBoundingClientRect() : null;
          const asideRect = document.querySelector('aside')?.getBoundingClientRect() || null;
          const mainRect = document.querySelector('main')?.getBoundingClientRect() || null;
          return {
            dir: document.documentElement.dir || 'ltr',
            innerWidth: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            asideX: asideRect ? asideRect.x : null,
            mainX: mainRect ? mainRect.x : null,
            targetRect: rect
              ? { left: rect.left, right: rect.right, width: rect.width, height: rect.height }
              : null,
          };
        }, keySelector);

        assert(metrics.dir === 'rtl', viewName + ': expected dir=rtl, got ' + metrics.dir);
        assert(
          metrics.scrollWidth <= metrics.innerWidth + 2,
          viewName + ': horizontal overflow detected (' + metrics.scrollWidth + ' > ' + (metrics.innerWidth + 2) + ')'
        );
        assert(
          metrics.asideX !== null && metrics.mainX !== null && metrics.asideX > metrics.mainX,
          viewName + ': sidebar must sit on the right side in RTL'
        );
        if (keySelector) {
          assert(
            metrics.targetRect && metrics.targetRect.width > 0 && metrics.targetRect.height > 0,
            viewName + ': ' + description + ' has zero dimensions'
          );
          assert(
            metrics.targetRect.left >= -2 && metrics.targetRect.right <= metrics.innerWidth + 2,
            viewName +
              ': ' +
              description +
              ' escapes viewport bounds (' +
              Math.round(metrics.targetRect.left) +
              '..' +
              Math.round(metrics.targetRect.right) +
              ' vs 0..' +
              metrics.innerWidth +
              ')'
          );
        }
      };

      const switchLocale = async (optionPattern, expectedDir) => {
        await page.locator('#app-ui-language').first().click();
        const opt = page.locator('button:visible').filter({ hasText: optionPattern }).first();
        await opt.waitFor({ state: 'visible', timeout: 5000 });
        await opt.click();
        await page.waitForFunction(
          (dir) => (document.documentElement.dir || 'ltr') === dir,
          expectedDir,
          { timeout: 6000 }
        );
        await page.waitForTimeout(250);
      };

      // Open Settings -> General and switch locale to Arabic (ar, RTL)
      await page.locator('aside button').filter({ hasText: /Settings/i }).last().click();
      await page.waitForTimeout(250);
      const generalTab = page.locator('main button:visible').filter({ hasText: /^General$/i }).first();
      await generalTab.waitFor({ state: 'visible', timeout: 5000 });
      await generalTab.click();
      await switchLocale(/العربية/, 'rtl');

      // 1. Settings (RTL)
      await assertRtlNoOverflow('Settings', 'main', 'settings content container');
      steps.push('PASS: RTL Settings verified (dir=rtl, zero overflow, sidebar right)');

      // 2. Subtitles (RTL) with sample SRT loaded
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await assertRtlNoOverflow('Subtitles', '#sub-row-1', 'first subtitle row (#sub-row-1)');
      steps.push('PASS: RTL Subtitles verified (dir=rtl, zero overflow, row in viewport)');

      // 3. History (RTL) with seeded entries
      await page.locator('[data-testid="sidebar-nav-history"]').first().click();
      await assertRtlNoOverflow('History', '[data-testid="history-search-input"]', 'history search input');
      await assertRtlNoOverflow(
        'History',
        '[data-testid="history-entry-card-e2e-hist-1"]',
        'seeded history card'
      );
      steps.push('PASS: RTL History verified (dir=rtl, zero overflow, search & card in viewport)');

      // 4. Benchmarks (RTL)
      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await assertRtlNoOverflow(
        'Benchmarks',
        '[data-testid="polish-tts-catalog-card"]',
        'Polish TTS catalog card'
      );
      steps.push('PASS: RTL Benchmarks verified (dir=rtl, zero overflow, catalog card in viewport)');

      // Restore English (en, LTR)
      await page.locator('aside button').filter({ hasText: /الإعدادات|Settings/i }).last().click();
      await page.waitForTimeout(250);
      const arGeneralTab = page.locator('main button:visible').filter({ hasText: /عام|General/i }).first();
      await arGeneralTab.waitFor({ state: 'visible', timeout: 5000 });
      await arGeneralTab.click();
      await switchLocale(/English/i, 'ltr');
      assert(
        (await page.evaluate(() => document.documentElement.dir || 'ltr')) === 'ltr',
        'Expected dir=ltr after restoring English locale'
      );
      steps.push('PASS: Restored English (en) locale (dir=ltr)');
    `;
  },
};
