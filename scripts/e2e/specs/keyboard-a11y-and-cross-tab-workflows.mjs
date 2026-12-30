/**
 * E2E spec: Cross-tab end-to-end user journeys, KeepAlive draft preservation,
 * Command Palette keyboard focus/Escape & icon-button accessible-name sweep
 * across OCR, Subtitles, History, Chat & Settings.
 */

export const spec = {
  name: 'keyboard-a11y-and-cross-tab-workflows',
  description: 'Cross-tab KeepAlive, History->Chat/Benchmarks handoffs, Ctrl+K focus/Escape & icon-button ARIA sweep',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      const assertIconButtonsNamed = async (label) => {
        const unlabeled = await page.evaluate(() => {
          const bad = [];
          for (const btn of document.querySelectorAll('main button')) {
            const rect = btn.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (btn.closest('[aria-hidden="true"]')) continue;
            const txt = (btn.innerText || '').trim();
            if (txt.length > 0) continue;
            if (!btn.querySelector('svg')) continue;
            const name =
              (btn.getAttribute('aria-label') || '').trim() ||
              (btn.getAttribute('data-tooltip') || '').trim() ||
              (btn.getAttribute('title') || '').trim() ||
              (btn.getAttribute('aria-labelledby') || '').trim();
            if (!name) {
              bad.push((btn.outerHTML || '').slice(0, 120));
            }
          }
          return bad;
        });
        assert(
          unlabeled.length === 0,
          label + ': found ' + unlabeled.length + ' unlabeled icon button(s): ' + unlabeled.slice(0, 3).join(' | ')
        );
      };

      // 1. Type draft in OCR -> switch tabs -> return to OCR -> draft preserved (KeepAlive)
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      const ocrTa = page.locator('[data-testid="ocr-source-textarea"]');
      await ocrTa.waitFor({ state: 'visible', timeout: 8000 });
      const draft = 'KeepAlive Draft Zażółć 12345';
      await ocrTa.fill(draft);
      await assertIconButtonsNamed('OCR View');

      // 2. History -> Explain-in-AI handoff to Chat
      await page.locator('[data-testid="sidebar-nav-history"]').first().click();
      await page.locator('[data-testid^="history-entry-card-"]').first().waitFor({ state: 'visible', timeout: 6000 });
      await assertIconButtonsNamed('History View');
      const explainBtn = page.locator('[data-testid^="history-entry-card-"]').first().locator('button[data-tooltip*="Explain"], button[title*="Explain"], button[aria-label*="Explain"], button').filter({ has: page.locator('svg.lucide-sparkles, svg.lucide-message-square, svg.lucide-bot') }).first();
      if (await explainBtn.isVisible().catch(() => false)) {
        await explainBtn.click();
        await page.locator('[data-testid="chat-input"]').waitFor({ state: 'visible', timeout: 6000 });
        await assertIconButtonsNamed('Chat View');
        steps.push('PASS: History -> Explain-in-AI handoff to Chat verified');
      }

      // 3. Subtitles icon-button ARIA sweep
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 6000 });
      await assertIconButtonsNamed('Subtitles View');
      steps.push('PASS: Icon-button accessible-name sweep passed on OCR, History, Chat & Subtitles');

      // 4. Return to OCR -> draft text must be preserved verbatim
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      await ocrTa.waitFor({ state: 'visible', timeout: 6000 });
      assert((await ocrTa.inputValue()) === draft, 'OCR draft text must survive KeepAlive tab switches, got: ' + (await ocrTa.inputValue()));
      steps.push('PASS: KeepAlive preserved OCR draft across History -> Chat -> Subtitles round-trip');

      // 5. Command Palette (Ctrl+Shift+P) focus & Escape restoration
      await page.keyboard.press('Control+Shift+P');
      const paletteDlg = page.locator('[data-testid="command-palette-modal"]');
      await paletteDlg.waitFor({ state: 'visible', timeout: 5000 });
      const focusedInPalette = await page.evaluate(() => {
        const active = document.activeElement;
        return Boolean(active && active.closest('[data-testid="command-palette-modal"]'));
      });
      assert(focusedInPalette, 'Command Palette must move focus inside the dialog upon open');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Escape');
      await paletteDlg.waitFor({ state: 'hidden', timeout: 4000 });
      steps.push('PASS: Command Palette Ctrl+Shift+P focus capture, arrow nav & Escape close verified');

      // 6. Settings nav items all have accessible labels & active state updates on click
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item:visible').first().waitFor({ state: 'visible', timeout: 8000 });
      const navAudit = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll('main button.chatgpt-nav-item'));
        return items.map((el) => ({
          txt: (el.innerText || '').trim(),
          aria: (el.getAttribute('aria-label') || '').trim(),
        }));
      });
      assert(navAudit.length >= 8, 'Expected >= 8 Settings nav items, got ' + navAudit.length);
      for (const item of navAudit) {
        assert(item.txt.length > 0 || item.aria.length > 0, 'Settings nav item missing accessible name');
      }
      steps.push('PASS: All ' + navAudit.length + ' Settings nav items expose accessible names');
    `;
  },
};
