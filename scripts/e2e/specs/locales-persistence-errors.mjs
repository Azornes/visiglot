/**
 * E2E spec: Persistence across page reload, 4-locale sweep (en/pl/de/ar RTL),
 * compact 760x700 viewport overflow check, strict theme toggle round-trip,
 * and IPC error resilience.
 */

export const spec = {
  name: 'locales-persistence-errors',
  description: 'Reload persistence, en/pl/de/ar RTL sweep, compact viewport, theme & IPC errors',
  preambleOptions: {
    seedHistory: true,
    ignoreConsolePatterns: ['WebSocket', 'E2E simulated IPC failure'],
  },
  buildBody() {
    return `
      // 1. Persistence across reload: theme, game profile, glossary term, audiobook project
      const ocrNav = page.locator('aside button').filter({ hasText: /OCR|Translator/i }).first();
      await ocrNav.click();
      await page.locator('[data-testid="game-profile-save-btn"]').click();
      await page.locator('[data-testid="game-profile-name-input"]').fill('Persisted E2E Profile');
      await page.locator('[data-testid="game-profile-confirm-save-btn"]').click();
      await page.locator('[data-testid="game-profile-delete-btn"]').waitFor({ state: 'visible', timeout: 5000 });

      const audiobooksNav = page.locator('[data-testid="sidebar-nav-audiobooks"]').first();
      await audiobooksNav.click();
      await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
      await page.locator('[data-testid="audiobook-paste-textarea"]').fill('# Persist Chapter' + String.fromCharCode(10) + String.fromCharCode(10) + 'Reload safe paragraph.');
      await page.locator('[data-testid="audiobook-paste-submit-btn"]').click();
      await page.locator('[data-testid="audiobook-segment-0"]').waitFor({ state: 'visible', timeout: 5000 });

      const themeBtn = page.locator('aside button').filter({ hasText: /Light mode|Dark mode|Tryb jasny|Tryb ciemny/i }).first();
      await themeBtn.waitFor({ state: 'visible', timeout: 5000 });
      const initialTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
      await themeBtn.click();
      await page.waitForTimeout(250);
      const toggledTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
      assert(initialTheme !== toggledTheme, 'Theme toggle should switch data-theme');

      // Reload & assert state persisted
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('aside').first().waitFor({ state: 'visible', timeout: 10000 });
      await page.waitForTimeout(300);
      const themeAfterReload = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
      assert(themeAfterReload === toggledTheme, 'Theme did not persist across reload: ' + themeAfterReload);

      const profilesRaw = await page.evaluate(() => localStorage.getItem('visiglot_game_profiles_v1') || '');
      assert(profilesRaw.includes('Persisted E2E Profile'), 'Saved Game Profile did not persist across reload');

      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.waitForTimeout(300);
      const audiobooksStore = await page.evaluate(() => localStorage.getItem('visiglot_browser_audiobooks_v1') || '');
      assert(audiobooksStore.includes('Reload safe paragraph.'), 'Audiobook project did not persist across reload');

      // Toggle theme back to original
      await themeBtn.click();
      await page.waitForTimeout(200);
      assert(
        (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === initialTheme,
        'Theme toggle round-trip failed'
      );
      steps.push('PASS: Reload persistence (theme, game profile, audiobook) & theme round-trip verified');

      // 2. 4-locale sweep: pl -> de -> ar (RTL) -> en
      const openSettingsGeneral = async (settingsPattern, generalPattern) => {
        const navBtn = page.locator('aside button').filter({ hasText: settingsPattern }).last();
        await navBtn.click();
        await page.waitForTimeout(250);
        const tabBtn = page.locator('main button:visible').filter({ hasText: generalPattern }).first();
        await tabBtn.waitFor({ state: 'visible', timeout: 5000 });
        await tabBtn.click();
        await page.waitForTimeout(200);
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

      await openSettingsGeneral(/Settings/i, /^General$/i);

      // Polish (pl)
      await switchLocale(/Polski/i, 'ltr');
      const plSidebar = await page.locator('aside').first().innerText();
      assert(
        plSidebar.includes('Historia') && plSidebar.includes('Napisy') && plSidebar.includes('Audiobooki'),
        'Expected Polish sidebar labels in pl locale, got: ' + plSidebar
      );
      steps.push('PASS: Polish (pl) locale verified (dir=ltr)');

      // German (de)
      await switchLocale(/Deutsch/i, 'ltr');
      const deSidebar = await page.locator('aside').first().innerText();
      assert(
        deSidebar.includes('Verlauf') && deSidebar.includes('Untertitel') && deSidebar.includes('Hörbücher'),
        'Expected German sidebar labels in de locale, got: ' + deSidebar
      );
      steps.push('PASS: German (de) locale verified (dir=ltr)');

      // Arabic (ar) RTL
      await switchLocale(/العربية/, 'rtl');
      const rtlState = await page.evaluate(() => {
        const asideRect = document.querySelector('aside')?.getBoundingClientRect();
        const mainRect = document.querySelector('main')?.getBoundingClientRect();
        const visibleNavButtons = Array.from(document.querySelectorAll('aside button'))
          .map((btn) => btn.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0);
        return {
          dir: document.documentElement.dir,
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          asideRect,
          mainRect,
          visibleNavCount: visibleNavButtons.length,
        };
      });
      assert(rtlState.dir === 'rtl', 'Expected dir=rtl in Arabic');
      assert(rtlState.asideRect && rtlState.mainRect && rtlState.asideRect.x > rtlState.mainRect.x, 'Sidebar must sit on right in RTL');
      assert(rtlState.visibleNavCount >= 5, 'Expected >= 5 visible RTL nav buttons');
      assert(rtlState.scrollWidth <= rtlState.innerWidth + 24, 'Horizontal overflow in RTL Settings');

      await page.locator('aside button').first().click();
      await page.waitForTimeout(250);
      const rtlOcrOverflow = await page.evaluate(() => ({
        dir: document.documentElement.dir,
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      assert(rtlOcrOverflow.dir === 'rtl', 'RTL dir must persist across tab switches');
      assert(rtlOcrOverflow.scrollWidth <= rtlOcrOverflow.innerWidth + 24, 'Horizontal overflow in RTL OCR');
      steps.push('PASS: Arabic (ar) RTL layout verified (no overflow, sidebar right-aligned)');

      // Restore English (en)
      await openSettingsGeneral(/الإعدادات|Settings/i, /عام|General/i);
      await switchLocale(/English/i, 'ltr');
      steps.push('PASS: Restored English (en) locale (dir=ltr)');

      // 3. Compact 760x700 viewport overflow check
      await page.setViewportSize({ width: 760, height: 700 });
      for (const view of [
        { name: 'OCR', selector: () => page.locator('aside button').filter({ hasText: /OCR|Translator/i }).first() },
        { name: 'History', selector: () => page.locator('aside button').filter({ hasText: /History/i }).first() },
        { name: 'Settings', selector: () => page.locator('aside button').filter({ hasText: /Settings/i }).last() },
      ]) {
        await view.selector().click();
        await page.waitForTimeout(250);
        const metrics = await page.evaluate(() => {
          const rect = document.querySelector('main')?.getBoundingClientRect();
          return {
            innerWidth: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            mainWidth: rect ? rect.width : 0,
            mainHeight: rect ? rect.height : 0,
          };
        });
        assert(metrics.scrollWidth <= metrics.innerWidth + 24, 'Compact overflow in ' + view.name);
        assert(metrics.mainWidth >= 420 && metrics.mainHeight >= 400, 'Compact main too small in ' + view.name);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      steps.push('PASS: Compact 760x700 viewport verified across OCR, History & Settings');

      // 4. IPC error resilience: simulate translate_text failure and ensure no uncaught crash
      await page.locator('aside button').filter({ hasText: /OCR|Translator/i }).first().click();
      await page.locator('[data-testid="ocr-input-mode-text"]').first().click();
      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__ORIG_INVOKE__ = orig;
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'translate_text') {
            throw new Error('E2E simulated IPC failure');
          }
          return orig(cmd, args);
        };
      });
      await page.locator('[data-testid="ocr-source-textarea"]').first().fill('Uncached error probe phrase');
      await page.locator('[data-testid="ocr-translate-now-btn"]').click();
      await page.waitForTimeout(500);
      await page.evaluate(() => {
        if (window.__ORIG_INVOKE__) {
          window.__TAURI_INTERNALS__.invoke = window.__ORIG_INVOKE__;
          delete window.__ORIG_INVOKE__;
        }
      });
      assert(await page.locator('aside').first().isVisible(), 'App shell must remain interactive after IPC error');
      steps.push('PASS: IPC translate_text failure handled gracefully without crash');
    `;
  },
};
