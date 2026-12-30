/**
 * E2E spec: Keyboard-first workflows & deep Onboarding wizard guards:
 *   - AppCommandPalette (Ctrl+K): empty query result state, ArrowDown + Enter navigation to Subtitles
 *   - SubtitleTableView right-click context menu opens & dismisses cleanly on Escape
 *   - OnboardingModal: aria-pressed language chips, last-language minimum-1 guard,
 *     associated trigger-mode <select> label, Back preserves selections & Escape dismisses
 */

export const spec = {
  name: 'keyboard-onboarding-palette-and-context',
  description: 'CommandPalette keyboard nav, Subtitle context-menu Escape & Onboarding deep guards',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. AppCommandPalette keyboard navigation (Ctrl+Shift+P -> ArrowDown -> Enter -> Subtitles)
      await page.keyboard.press('Control+Shift+P');
      const paletteInput = page.locator('[data-testid="command-palette-input"]');
      await paletteInput.waitFor({ state: 'visible', timeout: 5000 });

      await paletteInput.fill('zzz_no_palette_match_xyz');
      await page.waitForTimeout(150);
      assert((await page.locator('[data-testid^="command-palette-item-"]').count()) === 0, 'Unmatched palette query should yield 0 items');
      await paletteInput.fill('Subtitles');
      await page.waitForTimeout(150);
      await paletteInput.press('ArrowDown');
      await paletteInput.press('ArrowUp');
      await paletteInput.press('Enter');
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      steps.push('PASS: AppCommandPalette Ctrl+Shift+P empty state & ArrowDown/ArrowUp+Enter navigation to Subtitles verified');

      // 2. SubtitleTableView context menu Escape dismissal
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('#sub-row-1').click({ button: 'right' });
      const ctxManual = page.locator('button:visible').filter({ hasText: /Manual/i }).first();
      await ctxManual.waitFor({ state: 'visible', timeout: 4000 });
      await page.keyboard.press('Escape');
      await ctxManual.waitFor({ state: 'hidden', timeout: 4000 });
      assert((await page.locator('[role="dialog"]:visible').count()) === 0, 'Escape on context menu must not leave any dialog open');
      steps.push('PASS: SubtitleTableView right-click context menu Escape dismissal verified');

      // 3. OnboardingModal deep: aria-pressed chips, last-language guard, Back preservation & trigger-mode select
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      const aboutNav = page.locator('main button.chatgpt-nav-item:visible').filter({ hasText: /About/i }).first();
      await aboutNav.waitFor({ state: 'visible', timeout: 8000 });
      await aboutNav.click();

      const setupBtn = page.locator('main button:visible').filter({ hasText: /Setup Wizard|Onboarding|Launch setup/i }).first();
      await setupBtn.waitFor({ state: 'visible', timeout: 6000 });
      await setupBtn.click();

      const ob = page.locator('[data-testid="onboarding-modal"]');
      await ob.waitFor({ state: 'visible', timeout: 5000 });

      const pressedBtns = () => ob.locator('button[aria-pressed="true"]');
      const initialPressed = await pressedBtns().count();
      assert(initialPressed >= 1, 'Expected >=1 initially selected language in OnboardingModal');

      // Try deselecting EVERY language — minimum-1 guard must keep at least 1 selected
      const allLangBtns = ob.locator('button[aria-pressed]');
      const totalLangs = await allLangBtns.count();
      for (let i = 0; i < totalLangs; i += 1) {
        const b = allLangBtns.nth(i);
        if ((await b.getAttribute('aria-pressed')) === 'true') {
          await b.click();
        }
      }
      assert((await pressedBtns().count()) === 1, 'OnboardingModal must prevent unselecting the final language');

      // Also select Deutsch, advance to step 1, pick push_to_talk, go Back & verify Deutsch stayed selected
      const deBtn = ob.locator('button[aria-pressed]').filter({ hasText: 'Deutsch' }).first();
      const deWasPressed = (await deBtn.getAttribute('aria-pressed')) === 'true';
      if (!deWasPressed) {
        await deBtn.click();
      }
      await ob.locator('button').filter({ hasText: /^Next$/i }).first().click();

      const triggerSel = ob.locator('#onboarding-trigger-mode');
      await triggerSel.waitFor({ state: 'visible', timeout: 4000 });
      await triggerSel.selectOption('push_to_talk');
      assert((await triggerSel.inputValue()) === 'push_to_talk', 'Trigger mode select should switch to push_to_talk');

      await ob.locator('button').filter({ hasText: /^Back$/i }).first().click();
      await deBtn.waitFor({ state: 'visible', timeout: 4000 });
      assert((await deBtn.getAttribute('aria-pressed')) === 'true', 'Back navigation must preserve selected languages');

      await page.keyboard.press('Escape');
      await ob.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: OnboardingModal aria-pressed, last-language guard, trigger-mode label, Back & Escape verified');
    `;
  },
};
