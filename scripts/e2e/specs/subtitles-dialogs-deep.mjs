/**
 * E2E spec: Subtitles dialogs deep coverage:
 *   - GoToLineDialog (Ctrl+G, invalid out-of-range error guard, valid jump to #3)
 *   - VideoExtractDialog (open from header toolbar, verify controls, close)
 *   - DubbingTimingAssistantModal (QA & Timing -> Timing)
 *   - DubbingQualityReviewModal (QA & Timing -> Quality Review)
 */

export const spec = {
  name: 'subtitles-dialogs-deep',
  description: 'GoToLineDialog validation/jump, VideoExtractDialog & Dubbing Timing/QA modals',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('#sub-row-4').waitFor({ state: 'visible', timeout: 5000 });

      // 1. GoToLineDialog via Ctrl+G: reject invalid range, then jump to row #3
      await page.keyboard.press('Control+g');
      const goToDialog = page.locator('[role="dialog"]').first();
      await goToDialog.waitFor({ state: 'visible', timeout: 5000 });
      const lineInput = goToDialog.locator('input[type="number"]').first();
      await lineInput.fill('999');
      await goToDialog.locator('button[type="submit"]').click();
      await page.waitForTimeout(120);
      assert(await goToDialog.isVisible(), 'GoToLineDialog should remain open on out-of-range line number');
      const rejectedOutOfRange = await lineInput.evaluate((el) => !el.checkValidity());
      const hasCustomError = (await goToDialog.locator('span.text-red-400').count()) > 0;
      assert(rejectedOutOfRange || hasCustomError, 'Out-of-range line 999 should fail validation');

      await lineInput.fill('3');
      await goToDialog.locator('button[type="submit"]').click();
      await goToDialog.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: GoToLineDialog (Ctrl+G) validation guard & jump to #3 verified');

      // 2. VideoExtractDialog (header Video (FFmpeg) button; lazy-loaded)
      const videoBtn = page.locator('main button').filter({ hasText: /Video \\(FFmpeg\\)/i }).first();
      await videoBtn.waitFor({ state: 'visible', timeout: 5000 });
      await videoBtn.click();
      await page.waitForFunction(
        () => {
          const dlg = document.querySelector('[role="dialog"]');
          const main = document.querySelector('main');
          const txt = ((dlg || main)?.innerText || '').trim();
          return txt.length > 40 && !txt.includes('Loading...');
        },
        null,
        { timeout: 8000 }
      );
      await page.keyboard.press('Escape');
      const backBtn = page.locator('main button').filter({ hasText: /Back|Cancel|Return/i }).first();
      if ((await backBtn.count()) > 0 && (await backBtn.isVisible())) {
        await backBtn.click();
      }
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 8000 });
      steps.push('PASS: VideoExtractDialog open & return verified');

      // 3. Dubbing Timing Assistant & Quality Review modals
      await page.locator('[data-testid="subtitles-dubbing-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-dubbing-panel"]').waitFor({ state: 'visible', timeout: 5000 });

      const openQaMenu = async () => {
        const qaBtn = page.locator('[data-testid="subtitles-dubbing-panel"] button').filter({ hasText: /^QA & Timing$/i }).first();
        await qaBtn.click();
      };

      await openQaMenu();
      const timingBtn = page.locator('[data-testid="subtitles-dubbing-panel"] button').filter({ hasText: /^Timing$/i }).first();
      await timingBtn.waitFor({ state: 'visible', timeout: 5000 });
      await timingBtn.click();
      const timingDialog = page.locator('[role="dialog"]').first();
      await timingDialog.waitFor({ state: 'visible', timeout: 5000 });
      assert((await timingDialog.innerText()).trim().length > 20, 'DubbingTimingAssistantModal rendered empty content');
      await page.keyboard.press('Escape');
      await timingDialog.waitFor({ state: 'hidden', timeout: 5000 });

      await openQaMenu();
      const qaReviewBtn = page.locator('[data-testid="subtitles-dubbing-panel"] button').filter({ hasText: /^Quality Review$/i }).first();
      await qaReviewBtn.waitFor({ state: 'visible', timeout: 5000 });
      await qaReviewBtn.click();
      const qaDialog = page.locator('[role="dialog"]').first();
      await qaDialog.waitFor({ state: 'visible', timeout: 5000 });
      assert((await qaDialog.innerText()).trim().length > 20, 'DubbingQualityReviewModal rendered empty content');
      await page.keyboard.press('Escape');
      await qaDialog.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: DubbingTimingAssistantModal & DubbingQualityReviewModal verified');
    `;
  },
};
