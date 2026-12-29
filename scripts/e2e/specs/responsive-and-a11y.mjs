/**
 * E2E spec: Responsive layout overflow audit (960x680 split-screen & 1280x800 desktop)
 * and DOM accessibility hygiene (duplicate IDs & unlabeled icon buttons) across all 7 views.
 */

export const spec = {
  name: 'responsive-and-a11y',
  description: 'Zero overflow across 960x680/1280x800 viewports, duplicate ID & ARIA hygiene',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      const viewports = [
        { label: 'desktop-1280x800', width: 1280, height: 800 },
        { label: 'compact-960x680', width: 960, height: 680 },
      ];
      const views = [
        { label: 'ocr', selector: '[data-testid="sidebar-nav-ocr"]' },
        { label: 'subtitles', selector: '[data-testid="sidebar-nav-subtitles"]' },
        { label: 'audiobooks', selector: '[data-testid="sidebar-nav-audiobooks"]' },
        { label: 'chat', selector: '[data-testid="sidebar-nav-chat"]' },
        { label: 'benchmarks', selector: '[data-testid="sidebar-nav-benchmarks"]' },
        { label: 'history', selector: '[data-testid="sidebar-nav-history"]' },
        { label: 'settings', selector: 'aside button.sidebar-nav-item', pick: 'last' },
      ];

      for (const vp of viewports) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.waitForTimeout(200);
        for (const view of views) {
          await page.evaluate(({ selector, pick }) => {
            const matches = Array.from(document.querySelectorAll(selector));
            const btn = pick === 'last' ? matches.at(-1) : matches[0];
            if (!btn) throw new Error('Missing nav button for ' + selector);
            btn.click();
          }, { selector: view.selector, pick: view.pick || 'first' });
          await page.waitForTimeout(350);

          const audit = await page.evaluate(() => {
            const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
            const ids = new Map();
            for (const el of document.querySelectorAll('[id]')) {
              const id = el.id;
              if (!id) continue;
              ids.set(id, (ids.get(id) || 0) + 1);
            }
            const dupIds = Array.from(ids.entries()).filter(([, c]) => c > 1).map(([id]) => id);
            const main = document.querySelector('main');
            const rect = main ? main.getBoundingClientRect() : { width: 0, height: 0 };
            const unlabeledNavButtons = Array.from(
              document.querySelectorAll('aside button, header button')
            )
              .filter((b) => {
                const r = b.getBoundingClientRect();
                if (r.width === 0 || r.height === 0) return false;
                const label = (
                  b.getAttribute('aria-label') ||
                  b.getAttribute('data-tooltip') ||
                  b.getAttribute('title') ||
                  b.innerText ||
                  ''
                ).trim();
                return label.length === 0;
              })
              .map((b) => b.outerHTML.slice(0, 120));
            return {
              docOverflow,
              dupIds,
              mainWidth: Math.round(rect.width),
              mainHeight: Math.round(rect.height),
              unlabeledNavButtons,
            };
          });

          assert(
            audit.docOverflow <= 2,
            vp.label + ' / ' + view.label + ': horizontal document overflow ' + audit.docOverflow + 'px'
          );
          assert(
            audit.mainWidth >= 300 && audit.mainHeight >= 250,
            vp.label + ' / ' + view.label + ': collapsed main area ' + audit.mainWidth + 'x' + audit.mainHeight
          );
          assert(
            audit.dupIds.length === 0,
            vp.label + ' / ' + view.label + ': duplicate DOM IDs found: ' + audit.dupIds.join(', ')
          );
          assert(
            audit.unlabeledNavButtons.length === 0,
            vp.label + ' / ' + view.label + ': unlabeled sidebar/header buttons: ' + JSON.stringify(audit.unlabeledNavButtons)
          );
        }
        steps.push('PASS: ' + vp.label + ' passed overflow, duplicate-ID & ARIA audit across all 7 views');
      }
    `;
  },
};
