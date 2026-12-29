/**
 * E2E spec: Deep 7-tab audit in Polish (PL) and German (DE) locales —
 * checks dir=ltr, zero horizontal overflow, non-empty content, zero raw i18n keys,
 * and zero Polish UI leaks inside the German locale.
 */

export const spec = {
  name: 'locales-pl-de-deep-audit',
  description: 'All 7 views audited in PL and DE locales (overflow, raw keys & Polish leaks)',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      const switchLocaleTo = async (targetCode) => {
        const langBtn = page.locator('aside[aria-label="Sidebar Navigation"] button.lang-item').first();
        await langBtn.waitFor({ state: 'visible', timeout: 8000 });
        for (let i = 0; i < 6; i++) {
          const badge = await langBtn.evaluate((el) =>
            (el.querySelector('.lang-code-badge')?.textContent || '').trim().toUpperCase()
          );
          if (badge === targetCode) return;
          await langBtn.click();
          await page.waitForTimeout(180);
        }
        throw new Error('Could not switch locale to ' + targetCode);
      };

      const views = [
        { label: 'ocr', selector: '[data-testid="sidebar-nav-ocr"]' },
        { label: 'subtitles', selector: '[data-testid="sidebar-nav-subtitles"]' },
        { label: 'audiobooks', selector: '[data-testid="sidebar-nav-audiobooks"]' },
        { label: 'chat', selector: '[data-testid="sidebar-nav-chat"]' },
        { label: 'benchmarks', selector: '[data-testid="sidebar-nav-benchmarks"]' },
        { label: 'history', selector: '[data-testid="sidebar-nav-history"]' },
        { label: 'settings', selector: 'aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item', pick: 'last' },
      ];
      const rawKeyPattern = /\\b(?:nav|ocr|settings|subtitles|audiobooks|benchmarks|common)\\.[a-z][a-zA-Z0-9]{2,}\\b/;
      const dePolishLeaks = [
        'Ustawienia ogólne',
        'Wtyczki natywne',
        'Główne i Wygląd',
        'Rozpoznawanie mowy',
        'Dziennik zdarzeń',
        'Nie wczytano żadnego pliku napisów',
      ];

      for (const code of ['PL', 'DE']) {
        await switchLocaleTo(code);
        for (const v of views) {
          await page.evaluate(({ selector, pick }) => {
            const list = Array.from(document.querySelectorAll(selector));
            const btn = pick === 'last' ? list.at(-1) : list[0];
            if (!btn) throw new Error('Missing nav button for ' + selector);
            btn.click();
          }, { selector: v.selector, pick: v.pick || 'first' });

          const audit = await page.waitForFunction(
            (leaks) => {
              const main = document.querySelector('main');
              const text = (main ? main.innerText : '').trim();
              if (text.length <= 30) return false;
              const dir = document.documentElement.getAttribute('dir') || 'ltr';
              const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
              const polishHit = leaks.find((l) => text.includes(l)) || null;
              return { dir, overflow, len: text.length, text, polishHit };
            },
            code === 'DE' ? dePolishLeaks : [],
            { timeout: 8000 }
          ).then((h) => h.jsonValue());

          await page.waitForTimeout(150);
          assert(audit.dir === 'ltr', code + ' / ' + v.label + ': expected dir=ltr, got ' + audit.dir);
          assert(audit.overflow <= 2, code + ' / ' + v.label + ': horizontal overflow ' + audit.overflow + 'px');
          assert(audit.len > 30, code + ' / ' + v.label + ': rendered empty main content');
          const keyMatch = audit.text.match(new RegExp(rawKeyPattern.source));
          assert(!keyMatch, code + ' / ' + v.label + ': leaked raw i18n key ' + (keyMatch ? keyMatch[0] : ''));
          assert(!audit.polishHit, 'DE / ' + v.label + ': leaked Polish text "' + audit.polishHit + '"');
        }
        steps.push('PASS: ' + code + ' locale audited across all 7 views (0 overflow, 0 raw keys' + (code === 'DE' ? ', 0 PL leaks' : '') + ')');
      }

      await switchLocaleTo('EN');
    `;
  },
};
