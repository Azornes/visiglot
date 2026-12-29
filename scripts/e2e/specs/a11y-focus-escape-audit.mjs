/**
 * E2E spec: Keyboard Escape, dialog ARIA semantics & accessible-name hygiene
 * across core views (OCR, Subtitles, Audiobooks, Settings) plus Switch label
 * verification.
 */

export const spec = {
  name: 'a11y-focus-escape-audit',
  description: 'ARIA dialog roles, Escape dismissal, Switch labels & icon-button a11y audit',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const auditIconButtons = async (viewName) => {
        const missing = await page.evaluate(() => {
          const btns = Array.from(document.querySelectorAll('main button'));
          const offenders = [];
          for (const b of btns) {
            const r = b.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const text = (b.innerText || '').trim();
            const aria = (b.getAttribute('aria-label') || b.getAttribute('aria-labelledby') || '').trim();
            const tip = (b.getAttribute('title') || b.getAttribute('data-tooltip') || '').trim();
            if (!text && !aria && !tip) {
              offenders.push({
                testId: b.getAttribute('data-testid') || '',
                cls: (b.className || '').slice(0, 60),
                html: b.outerHTML.slice(0, 120),
              });
            }
          }
          return offenders;
        });
        assert(
          missing.length === 0,
          'Found unnamed icon-only buttons in ' + viewName + ': ' + JSON.stringify(missing)
        );
      };

      const checkSwitches = async (viewName) => {
        const bad = await page.evaluate(() => {
          const switches = Array.from(document.querySelectorAll('main input[role="switch"]'));
          const offenders = [];
          for (const el of switches) {
            const aria = (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || '').trim();
            const labelText = el.closest('label')?.innerText?.trim() || '';
            if (!aria && !labelText) {
              offenders.push(el.outerHTML.slice(0, 100));
            }
          }
          return { total: switches.length, offenders };
        });
        assert(
          bad.offenders.length === 0,
          'Found unlabeled role=switch controls in ' + viewName + ': ' + JSON.stringify(bad.offenders)
        );
        return bad.total;
      };

      // 1. OCR view
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      await page.locator('[data-testid="ocr-view-root"]').waitFor({ state: 'visible', timeout: 8000 });
      await auditIconButtons('OCR');

      // Language Presets dialog ARIA + Escape
      await page.locator('[data-testid="ocr-open-presets-btn"]').first().click();
      const presetsDialog = page.locator('[role="dialog"]').first();
      await presetsDialog.waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await presetsDialog.waitFor({ state: 'hidden', timeout: 5000 });

      // 2. Subtitles view
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
      await auditIconButtons('Subtitles');

      // 3. Audiobooks view
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.locator('[data-testid="audiobook-paste-text-btn"]').waitFor({ state: 'visible', timeout: 8000 });
      await auditIconButtons('Audiobooks');

      // 4. Settings -> General + Translation Switch a11y audit
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /^General$/i }).first().click();
      await page.locator('main input[role="switch"]').first().waitFor({ state: 'attached', timeout: 6000 });
      const generalSw = await checkSwitches('Settings General');
      assert(generalSw >= 1, 'Expected >= 1 Switch on Settings General tab');
      await auditIconButtons('Settings General');

      const quickSearchInput = page.locator('[data-testid="settings-quick-search-input"]').first();
      await quickSearchInput.fill('glossary');
      await page.locator('[data-testid="settings-quick-search-results"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-search-result-translation-glossary"]').first().click();
      await page.locator('[data-testid="glossary-enabled-toggle"]').waitFor({ state: 'visible', timeout: 6000 });
      const trSw = await checkSwitches('Settings Translation');
      assert(trSw >= 1, 'Expected >= 1 Switch on Settings Translation tab');
      await auditIconButtons('Settings Translation');

      // 5. Command Palette + Event Log Viewer Escape hygiene
      await page.keyboard.press('Control+Shift+p');
      await page.locator('[data-testid="command-palette-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="command-palette-modal"]').waitFor({ state: 'hidden', timeout: 5000 });

      await page.keyboard.press('Control+Shift+l');
      const logDialog = page.locator('[role="dialog"]').first();
      await logDialog.waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await logDialog.waitFor({ state: 'hidden', timeout: 5000 });

      steps.push('PASS: All visible icon buttons named & all switches labeled (general=' + generalSw + ', translation=' + trSw + ')');
      steps.push('PASS: Dialog ARIA role & Escape dismissal verified');
    `;
  },
};
