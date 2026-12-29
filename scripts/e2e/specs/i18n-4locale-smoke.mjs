/**
 * E2E spec: Cycle through all 4 supported locales (en -> pl -> de -> ar -> en)
 * via the sidebar language switcher and verify dir (LTR/RTL), lang badge,
 * non-empty translated chrome, and zero leaked raw i18n keys.
 */

export const spec = {
  name: 'i18n-4locale-smoke',
  description: '4-locale switcher (en/pl/de/ar), LTR/RTL direction & raw i18n key leak guard',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const langBtn = page.locator('aside[aria-label="Sidebar Navigation"] button.lang-item').first();
      await langBtn.waitFor({ state: 'visible', timeout: 8000 });

      const expectedCycle = [
        { code: 'EN', dir: 'ltr' },
        { code: 'PL', dir: 'ltr' },
        { code: 'DE', dir: 'ltr' },
        { code: 'AR', dir: 'rtl' },
        { code: 'EN', dir: 'ltr' },
      ];
      const rawKeyPattern = /\\b(?:nav|ocr|settings|subtitles|audiobooks|benchmarks|common)\\.[a-z][a-zA-Z0-9]{2,}\\b/;

      const visited = [];
      for (let i = 0; i < expectedCycle.length; i++) {
        const expected = expectedCycle[i];
        await page.waitForTimeout(200);
        const state = await page.evaluate(() => {
          const btn = document.querySelector('aside[aria-label="Sidebar Navigation"] button.lang-item');
          const badge = btn ? (btn.querySelector('.lang-code-badge')?.textContent || '').trim().toUpperCase() : '';
          const sidebarText = (document.querySelector('aside[aria-label="Sidebar Navigation"]')?.innerText || '').trim();
          const mainText = (document.querySelector('main')?.innerText || '').trim();
          return {
            badge,
            dir: document.documentElement.getAttribute('dir') || 'ltr',
            sidebarLen: sidebarText.length,
            mainLen: mainText.length,
            combined: sidebarText + '\\n' + mainText,
          };
        });
        assert(
          state.badge === expected.code,
          'Locale step ' + i + ': expected badge ' + expected.code + ', got ' + state.badge
        );
        assert(
          state.dir === expected.dir,
          'Locale ' + expected.code + ': expected dir=' + expected.dir + ', got ' + state.dir
        );
        assert(state.sidebarLen > 20 && state.mainLen > 40, 'Locale ' + expected.code + ' rendered empty content');
        const leakMatch = state.combined.match(rawKeyPattern);
        assert(
          !leakMatch,
          'Locale ' + expected.code + ' leaked raw i18n key: ' + (leakMatch ? leakMatch[0] : '')
        );
        visited.push(state.badge + ':' + state.dir);

        if (i < expectedCycle.length - 1) {
          await langBtn.click();
          await page.waitForTimeout(250);
        }
      }
      steps.push('PASS: 4-locale cycle verified with zero raw i18n key leaks (' + visited.join(' -> ') + ')');
    `;
  },
};
