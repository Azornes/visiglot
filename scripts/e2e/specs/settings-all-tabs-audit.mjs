/**
 * E2E spec: Sweep every SettingsView section tab in EN locale to catch runtime
 * crashes, blank panels, duplicate DOM IDs, and leaked Polish labels.
 */

export const spec = {
  name: 'settings-all-tabs-audit',
  description: 'All Settings tabs render cleanly with zero Polish leaks or duplicate IDs',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const settingsBtn = page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last();
      await settingsBtn.waitFor({ state: 'visible', timeout: 8000 });
      await settingsBtn.click();
      await page.waitForTimeout(350);

      const navBtns = page.locator('main button.chatgpt-nav-item');
      await navBtns.first().waitFor({ state: 'visible', timeout: 8000 });
      const count = await navBtns.count();
      assert(count >= 6, 'Expected >= 6 Settings section buttons, got ' + count);

      const polishLeaks = [
        'Ustawienia ogólne',
        'Wtyczki natywne',
        'Główne i Wygląd',
        'Brak wyników',
        'Rozpoznawanie mowy',
      ];
      const visited = [];
      for (let i = 0; i < count; i++) {
        const btn = navBtns.nth(i);
        const isVisible = await btn.isVisible().catch(() => false);
        if (!isVisible) continue;
        const label = ((await btn.innerText().catch(() => '')) || '').trim().split('\\n')[0].slice(0, 32);
        if (!label) continue;
        await btn.click();
        await page.waitForTimeout(180);
        const audit = await page.evaluate((leaks) => {
          const mainText = (document.querySelector('main')?.innerText || '').trim();
          const hitLeak = leaks.find((l) => mainText.includes(l)) || null;
          const ids = new Map();
          for (const el of document.querySelectorAll('[id]')) {
            if (!el.id) continue;
            ids.set(el.id, (ids.get(el.id) || 0) + 1);
          }
          const dupIds = Array.from(ids.entries()).filter(([, c]) => c > 1).map(([id]) => id);
          return { len: mainText.length, hitLeak, dupIds };
        }, polishLeaks);
        assert(audit.len > 40, 'Settings tab "' + label + '" rendered empty content');
        assert(!audit.hitLeak, 'Settings tab "' + label + '" leaked Polish label: ' + audit.hitLeak);
        assert(
          audit.dupIds.length === 0,
          'Settings tab "' + label + '" has duplicate DOM IDs: ' + audit.dupIds.join(', ')
        );
        visited.push(label);
      }
      assert(visited.length >= 6, 'Expected to visit >= 6 Settings tabs, visited: ' + JSON.stringify(visited));
      steps.push('PASS: Audited ' + visited.length + ' Settings tabs (' + visited.join(', ') + ') with 0 errors/leaks/dupIDs');
    `;
  },
};
