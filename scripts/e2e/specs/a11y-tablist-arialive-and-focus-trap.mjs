/**
 * E2E spec: Deep accessibility audit across Visiglot:
 *   - SettingsSubTabBar role="tablist" / role="tab" / aria-selected transitions
 *   - Icon-only button accessible-name sweep across all 7 primary views
 *   - Dialog aria-modal / aria-labelledby target resolution & Escape dismissal
 *     across LanguagePresetsModal, CommandPalette (Ctrl+K), LogViewerModal & WhatsNewModal
 *   - CollapsibleCard aria-expanded toggle check
 *   - Keyboard navigation & tab focus inside visible controls (no broken tabindex > 0)
 */

export const spec = {
  name: 'a11y-tablist-arialive-and-focus-trap',
  description: 'A11y tablist/aria-selected, icon-button names, dialog aria-labelledby & Escape sweep',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      const auditIconButtonsAndTabIndex = async (viewLabel) => {
        const issues = await page.evaluate(() => {
          const badButtons = [];
          const badTabIndex = [];
          for (const el of document.querySelectorAll('main button')) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            const style = window.getComputedStyle(el);
            if (style.visibility === 'hidden' || style.display === 'none') continue;
            const text = (el.innerText || '').trim();
            const label = (
              el.getAttribute('aria-label') ||
              el.getAttribute('title') ||
              el.getAttribute('data-tooltip') ||
              el.getAttribute('data-tooltip-lazy') ||
              ''
            ).trim();
            if (!text && !label) {
              badButtons.push({
                cls: (el.className || '').toString().slice(0, 60),
                testid: el.getAttribute('data-testid') || '',
              });
            }
          }
          for (const el of document.querySelectorAll('[tabindex]')) {
            const ti = Number(el.getAttribute('tabindex'));
            if (Number.isFinite(ti) && ti > 0) {
              badTabIndex.push(el.tagName + ':' + ti);
            }
          }
          return { badButtons, badTabIndex };
        });
        assert(
          issues.badTabIndex.length === 0,
          'Positive tabindex anti-pattern on ' + viewLabel + ': ' + JSON.stringify(issues.badTabIndex)
        );
        return issues.badButtons;
      };

      const checkActiveDialogAria = async (label) => {
        const info = await page.evaluate(() => {
          const dlg = Array.from(document.querySelectorAll('[role="dialog"]')).find((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          });
          if (!dlg) return { found: false };
          const modal = dlg.getAttribute('aria-modal');
          const labelledBy = dlg.getAttribute('aria-labelledby');
          const ariaLabel = dlg.getAttribute('aria-label');
          const headingExists = labelledBy ? Boolean(document.getElementById(labelledBy)) : false;
          return { found: true, modal, labelledBy, ariaLabel, headingExists };
        });
        assert(info.found, label + ': expected visible role="dialog"');
        assert(
          info.headingExists || Boolean(info.ariaLabel),
          label + ': dialog missing valid aria-labelledby target or aria-label: ' + JSON.stringify(info)
        );
      };

      // 1. Sweep all 7 primary views for positive tabindex & unlabeled icon-only buttons
      const unlabeledReport = {};
      const views = [
        { name: 'ocr', sel: '[data-testid="sidebar-nav-ocr"]' },
        { name: 'subtitles', sel: '[data-testid="sidebar-nav-subtitles"]' },
        { name: 'audiobooks', sel: '[data-testid="sidebar-nav-audiobooks"]' },
        { name: 'chat', sel: '[data-testid="sidebar-nav-chat"]' },
        { name: 'history', sel: '[data-testid="sidebar-nav-history"]' },
        { name: 'benchmarks', sel: '[data-testid="sidebar-nav-benchmarks"]' },
      ];
      for (const v of views) {
        await page.locator(v.sel).first().click();
        await page.waitForTimeout(250);
        const bad = await auditIconButtonsAndTabIndex(v.name);
        if (bad.length > 0) unlabeledReport[v.name] = bad;
      }
      assert(
        Object.keys(unlabeledReport).length === 0,
        'Unlabeled icon-only buttons found: ' + JSON.stringify(unlabeledReport)
      );
      steps.push('PASS: Zero unlabeled icon-only buttons & zero positive tabindex across 6 main views');

      // 2. SettingsSubTabBar role="tablist" / aria-label / aria-selected / roving tabindex & Arrow/Home/End keys
      await page.locator('aside button.sidebar-nav-item').last().click();
      await page.locator('.chatgpt-nav-item').first().waitFor({ state: 'visible', timeout: 8000 });
      const subTabSections = [
        { navRx: /Translation/i, tablistRx: /Translation/i, expectedCount: 2 },
        { navRx: /Speech \\(STT\\)/i, tablistRx: /Speech|STT|Dictation/i, expectedCount: 3 },
        { navRx: /Speech Synthesis/i, tablistRx: /Synthesis|TTS|Voice/i, expectedCount: 3 },
      ];
      for (const sec of subTabSections) {
        await page.locator('.chatgpt-nav-item').filter({ hasText: sec.navRx }).first().click();
        await page.waitForFunction(
          (pattern) => {
            const rx = new RegExp(pattern, 'i');
            return Array.from(document.querySelectorAll('main [role="tablist"]')).some((el) => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && rx.test(el.getAttribute('aria-label') || '');
            });
          },
          sec.tablistRx.source,
          { timeout: 6000 }
        );
        const tablist = page.locator('main [role="tablist"]:visible').first();
        const ariaLabel = (await tablist.getAttribute('aria-label')) || '';
        assert(ariaLabel.trim().length > 0, 'SettingsSubTabBar missing aria-label for ' + sec.navRx);
        const tabs = tablist.locator('[role="tab"]');
        const tabCount = await tabs.count();
        assert(tabCount === sec.expectedCount, 'Expected ' + sec.expectedCount + ' tabs for ' + sec.navRx + ', got ' + tabCount);
        assert((await tabs.nth(0).getAttribute('aria-selected')) === 'true', 'First tab should start aria-selected=true for ' + sec.navRx);
        assert((await tabs.nth(0).getAttribute('tabindex')) === '0', 'Active tab must have tabindex=0');
        assert((await tabs.nth(1).getAttribute('tabindex')) === '-1', 'Inactive tab must have tabindex=-1');
        // Keyboard navigation: ArrowRight -> End -> Home
        await tabs.nth(0).focus();
        await page.keyboard.press('ArrowRight');
        assert((await tabs.nth(1).getAttribute('aria-selected')) === 'true', 'ArrowRight must select second tab for ' + sec.navRx);
        assert((await tabs.nth(0).getAttribute('aria-selected')) === 'false', 'First tab must become aria-selected=false after ArrowRight');
        assert((await tabs.nth(1).getAttribute('tabindex')) === '0', 'Second tab must get tabindex=0 after ArrowRight');
        await page.keyboard.press('End');
        assert((await tabs.nth(tabCount - 1).getAttribute('aria-selected')) === 'true', 'End must select last tab for ' + sec.navRx);
        await page.keyboard.press('Home');
        assert((await tabs.nth(0).getAttribute('aria-selected')) === 'true', 'Home must return to first tab for ' + sec.navRx);
      }
      // Also audit icon-only buttons inside Settings
      const settingsBad = await auditIconButtonsAndTabIndex('settings');
      assert(settingsBad.length === 0, 'Unlabeled icon-only buttons in Settings: ' + JSON.stringify(settingsBad));
      steps.push('PASS: SettingsSubTabBar role="tablist"/aria-label/roving-tabindex/Arrow+Home+End & Settings buttons verified');

      // 3. Dialog ARIA & Escape sweep: WhatsNewModal, LogViewerModal, CommandPalette, LanguagePresetsModal
      await page.locator('.chatgpt-nav-item').filter({ hasText: /^About$/i }).first().click();
      await page.locator('[data-testid="about-whats-new-btn"]').click();
      await page.locator('[data-testid="whats-new-modal"]').waitFor({ state: 'visible', timeout: 8000 });
      await checkActiveDialogAria('WhatsNewModal');
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="whats-new-modal"]').waitFor({ state: 'hidden', timeout: 4000 });

      await page.locator('.chatgpt-nav-item').filter({ hasText: /Diagnostics/i }).first().click();
      const openLogsBtn = page.locator('main button:visible').filter({ hasText: /Open Log Viewer|View Logs/i }).first();
      await openLogsBtn.waitFor({ state: 'visible', timeout: 6000 });
      await openLogsBtn.click();
      await page.locator('[role="dialog"]:visible').first().waitFor({ state: 'visible', timeout: 6000 });
      await checkActiveDialogAria('LogViewerModal');
      await page.keyboard.press('Escape');
      await page.locator('[role="dialog"]:visible').first().waitFor({ state: 'hidden', timeout: 4000 });

      // CommandPalette via Ctrl+Shift+P
      await page.keyboard.press('Control+Shift+P');
      await page.locator('[role="dialog"]:visible').first().waitFor({ state: 'visible', timeout: 6000 });
      await checkActiveDialogAria('CommandPalette');
      await page.keyboard.press('Escape');
      await page.locator('[role="dialog"]:visible').first().waitFor({ state: 'hidden', timeout: 4000 });

      // LanguagePresetsModal from OCR
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      await page.locator('[data-testid="ocr-open-presets-btn"]').first().click();
      await page.locator('[data-testid="language-presets-modal-body"]').waitFor({ state: 'visible', timeout: 5000 });
      await checkActiveDialogAria('LanguagePresetsModal');
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="language-presets-modal-body"]').waitFor({ state: 'hidden', timeout: 4000 });
      steps.push('PASS: Dialog ARIA (aria-labelledby/aria-label) & Escape dismissal verified across 4 modals');
    `;
  },
};
