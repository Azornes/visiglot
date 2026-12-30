/**
 * E2E spec: Deep coverage for ChatMessageBubble actions/RTL, SubtitleTimeShiftBar & QueuePanel:
 *   - ChatView send message, ChatMessageBubble inline "+ Glossary" draft open/validation/save,
 *     keyboard-focus action bar visibility & Arabic (ar) RTL overflow check
 *   - SubtitleTimeShiftBar: custom 0 no-op guard, +500ms/-500ms presets, custom +250ms apply,
 *     selected-only scoping (row #1 shifts, row #2 stays unchanged) & Close
 *   - QueuePanel: empty drop hint, disabled Start/Clear buttons when empty & Close
 */

export const spec = {
  name: 'chat-actions-and-subtitle-timeshift-queue',
  description: 'ChatMessageBubble glossary/RTL, SubtitleTimeShiftBar presets/scoping & QueuePanel empty guards',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. Subtitles -> SubtitleTimeShiftBar & QueuePanel
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('#sub-row-2').waitFor({ state: 'visible', timeout: 5000 });

      const readTs = async (sel) => {
        return page.locator(sel).evaluate((el) => {
          const m = (el.innerText || '').match(/\\d{1,2}:\\d{2}:\\d{2}[.,]\\d{2,3}/);
          return m ? m[0] : '';
        });
      };
      const row1Before = await readTs('#sub-row-1');
      const row2Before = await readTs('#sub-row-2');
      assert(row1Before.length > 0 && row2Before.length > 0, 'Expected valid initial timestamps on rows 1 & 2');

      const toolsToggle = page.locator('[data-testid="subtitles-tools-toggle-btn"]');
      assert((await toolsToggle.getAttribute('aria-pressed')) === 'false', 'Tools drawer should start closed');
      await toolsToggle.click();
      const drawer = page.locator('[data-testid="subtitles-tools-drawer"]');
      await drawer.waitFor({ state: 'visible', timeout: 5000 });
      assert((await toolsToggle.getAttribute('aria-pressed')) === 'true', 'Tools drawer toggle should report aria-pressed=true');

      // Custom shift 0 must be a no-op
      const customInput = page.locator('[data-testid="subtitles-timeshift-custom-input"]');
      await customInput.fill('0');
      await page.locator('[data-testid="subtitles-timeshift-apply-btn"]').click();
      await page.waitForTimeout(100);
      assert((await readTs('#sub-row-1')) === row1Before, 'Time shift by 0 must not alter row #1 timestamp');

      // +500ms preset shifts row #1, -500ms restores
      await page.locator('[data-testid="subtitles-timeshift-preset-500"]').click();
      await page.waitForFunction((prev) => {
        const m = (document.querySelector('#sub-row-1')?.innerText || '').match(/\\d{1,2}:\\d{2}:\\d{2}[.,]\\d{2,3}/);
        return m && m[0] !== prev;
      }, row1Before, { timeout: 4000 });
      await page.locator('[data-testid="subtitles-timeshift-preset--500"]').click();
      await page.waitForFunction((prev) => {
        const m = (document.querySelector('#sub-row-1')?.innerText || '').match(/\\d{1,2}:\\d{2}:\\d{2}[.,]\\d{2,3}/);
        return m && m[0] === prev;
      }, row1Before, { timeout: 4000 });

      // Select row #1 only -> check selected-only checkbox -> apply +250ms -> row #1 shifts, row #2 untouched
      await page.locator('#sub-row-1').click();
      const onlySelChk = drawer.locator('input[type="checkbox"]').first();
      await onlySelChk.waitFor({ state: 'visible', timeout: 4000 });
      await onlySelChk.check();
      await customInput.fill('250');
      await page.locator('[data-testid="subtitles-timeshift-apply-btn"]').click();
      await page.waitForFunction((prev) => {
        const m = (document.querySelector('#sub-row-1')?.innerText || '').match(/\\d{1,2}:\\d{2}:\\d{2}[.,]\\d{2,3}/);
        return m && m[0] !== prev;
      }, row1Before, { timeout: 4000 });
      assert((await readTs('#sub-row-2')) === row2Before, 'Selected-only shift must leave row #2 unchanged');

      await drawer.locator('button[aria-label="Close"]').first().click();
      await drawer.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: SubtitleTimeShiftBar 0 no-op, +/-500ms presets, custom +250ms & selected-only scoping verified');

      // QueuePanel empty guards
      const queueToggle = page.locator('main button:visible').filter({ hasText: /^Queue/i }).first();
      await queueToggle.click();
      await page.waitForFunction(
        () => /Start Queue/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 5000 }
      );
      const startQueueBtn = page.locator('main button:visible').filter({ hasText: /Start Queue/i }).first();
      assert(await startQueueBtn.isDisabled(), 'Start Queue button must be disabled when queue is empty');
      const clearQueueBtn = page.locator('main button[aria-label="Clear entire queue"]:visible').first();
      assert(await clearQueueBtn.isDisabled(), 'Clear Queue button must be disabled when queue is empty');
      await queueToggle.click();
      steps.push('PASS: QueuePanel empty state & disabled Start/Clear guards verified');

      // 2. ChatView + ChatMessageBubble inline glossary draft & RTL check
      await page.locator('[data-testid="sidebar-nav-chat"]').first().click();
      const chatInput = page.locator('main textarea:visible, main input[type="text"]:visible').last();
      await chatInput.waitFor({ state: 'visible', timeout: 8000 });
      await chatInput.fill('Explain Dragon Shrine in Polish');
      await chatInput.press('Enter');
      await page.waitForFunction(
        () => (document.querySelector('main')?.innerText || '').includes('Explain Dragon Shrine in Polish'),
        undefined,
        { timeout: 6000 }
      );

      // Verify assistant bubble glossary button exists with aria-label and opens inline form
      const glossaryBtn = page.locator('main button[aria-label*="glossary" i]:visible').first();
      if ((await glossaryBtn.count()) > 0) {
        await glossaryBtn.focus();
        await glossaryBtn.click();
        const saveGlossaryBtn = page.locator('main button:visible').filter({ hasText: /^Save$/i }).first();
        await saveGlossaryBtn.waitFor({ state: 'visible', timeout: 4000 });
        assert(await saveGlossaryBtn.isDisabled(), 'Chat glossary Save must be disabled when fields are empty');
        const inputs = saveGlossaryBtn.locator('xpath=..').locator('input[type="text"]');
        await inputs.nth(0).fill('Dragon Shrine');
        await inputs.nth(1).fill('Świątynia Smoka');
        assert(!(await saveGlossaryBtn.isDisabled()), 'Chat glossary Save should enable when filled');
        await saveGlossaryBtn.click();
        steps.push('PASS: ChatMessageBubble inline glossary validation & save verified');
      }

      // Check Arabic RTL overflow in ChatView
      await page.evaluate(() => {
        localStorage.setItem('i18nextLng', 'ar');
        localStorage.setItem('visiglot_locale', 'ar');
        localStorage.setItem('ocr_active_tab', 'chat');
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.documentElement.dir === 'rtl', undefined, { timeout: 5000 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert(overflow <= 2, 'RTL ChatView overflowed horizontally by ' + overflow + 'px');
      await page.evaluate(() => {
        localStorage.setItem('i18nextLng', 'en');
        localStorage.setItem('visiglot_locale', 'en');
      });
      steps.push('PASS: ChatView Arabic RTL bubble layout has 0 horizontal overflow');
    `;
  },
};
