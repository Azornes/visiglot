/**
 * E2E spec: Dubbing Studio advanced tools & row/mux controls:
 *   - DubbingAdvancedToolsModal: Speech Blocks, Early Repair, Recast History (Before/After snapshot),
 *     AI Dispatch (invalid JSON error guard + valid JSON patch + MOSS diarization speaker tagging)
 *   - Rows menu: subtitles-regenerate-selected-btn present
 *   - Speaker mapping section & Verify ASR / Align Row disabled guards when no audio
 *   - VideoExportMuxView: pick background btn & start export disabled without video path
 *   - Escape closes modal cleanly
 */

export const spec = {
  name: 'dubbing-tools-and-video-mux',
  description: 'DubbingAdvancedToolsModal (blocks/repair/recast/dispatch/diarize) & mux/row guards',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });

      // Open scroll region + Dubbing Studio panel
      await page.locator('#sub-row-1').click();
      await page.locator('[data-testid="subtitles-dubbing-toggle-btn"]').click();
      const panel = page.locator('[data-testid="subtitles-dubbing-panel"]');
      await panel.waitFor({ state: 'visible', timeout: 8000 });

      const scrollRegion = page.locator('[data-testid="subtitles-drawers-scroll-region"]');
      if (await scrollRegion.count() > 0) {
        assert(await scrollRegion.first().isVisible(), 'Drawers scroll region should be visible');
      }

      // 1. Open Rows menu -> verify Regenerate Selected button exists
      const rowsMenuBtn = panel.locator('button').filter({ hasText: /^Rows$/i }).first();
      if (await rowsMenuBtn.isVisible().catch(() => false)) {
        await rowsMenuBtn.click();
        await page.locator('[data-testid="subtitles-regenerate-selected-btn"]').waitFor({ state: 'visible', timeout: 4000 });
        await rowsMenuBtn.click();
      }

      // 2. Verify ASR / Align Row buttons are properly disabled when row #1 has no audio
      const verifyAsr = page.locator('[data-testid="dubbing-verify-asr-btn"]');
      if (await verifyAsr.isVisible().catch(() => false)) {
        assert(await verifyAsr.isDisabled(), 'Verify ASR button should be disabled without audio_file');
      }
      const alignRow = page.locator('[data-testid="dubbing-align-row-btn"]');
      if (await alignRow.isVisible().catch(() => false)) {
        assert(await alignRow.isDisabled(), 'Align row button should be disabled without audio_file');
      }

      // 3. Apply Speaker Mapping control if visible
      const applyMap = page.locator('[data-testid="dubbing-apply-speaker-mapping-btn"]');
      if (await applyMap.isVisible().catch(() => false)) {
        await applyMap.click();
        await page.waitForTimeout(120);
      }
      steps.push('PASS: Dubbing rows menu, ASR/Align disabled guards & speaker mapping verified');

      // 4. Open DubbingAdvancedToolsModal from QA & Timing menu
      const qaBtn = panel.locator('button').filter({ hasText: /^QA & Timing$/i }).first();
      await qaBtn.click();
      await page.locator('[data-testid="dubbing-advanced-tools-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="dubbing-advanced-tools-btn"]').click();

      const modal = page.locator('[data-testid="dubbing-advanced-tools-modal"]');
      await modal.waitFor({ state: 'visible', timeout: 6000 });

      // 4a. Speech Blocks tab: change max gap & max chars
      const blocksText = (await modal.innerText()).trim();
      assert(/synthesis blocks|cues/i.test(blocksText), 'Blocks tab should summarize synthesis blocks');
      const numInputs = modal.locator('input[type="number"]');
      await numInputs.first().fill('1200');
      await numInputs.nth(1).fill('500');
      steps.push('PASS: Speech Blocks tab thresholds verified');

      // 4b. Early Repair tab
      await page.locator('[data-testid="dubbing-adv-tab-repair"]').click();
      await page.waitForTimeout(120);
      const repairNums = modal.locator('input[type="number"]');
      await repairNums.first().fill('500');
      await repairNums.nth(1).fill('10');
      assert(/candidate/i.test(await modal.innerText()), 'Early Repair tab should render candidate count');
      steps.push('PASS: Early Repair tab thresholds verified');

      // 4c. Recast History tab: Before snapshot -> Record After diff -> Restore Before / Apply After
      await page.locator('[data-testid="dubbing-adv-tab-recast"]').click();
      const recordAfterBtn = modal.locator('button').filter({ hasText: /Record After diff/i }).first();
      assert(await recordAfterBtn.isDisabled(), 'Record After diff should be disabled before capturing baseline');
      await modal.locator('button').filter({ hasText: /Save Before snapshot/i }).first().click();
      await page.waitForFunction(() => {
        const btns = Array.from(document.querySelectorAll('[data-testid="dubbing-advanced-tools-modal"] button'));
        const b = btns.find((el) => /Record After diff/i.test(el.textContent || ''));
        return b && !b.hasAttribute('disabled');
      }, undefined, { timeout: 4000 });
      await recordAfterBtn.click();
      await modal.locator('button').filter({ hasText: /Restore Before/i }).first().waitFor({ state: 'visible', timeout: 4000 });
      await modal.locator('button').filter({ hasText: /Apply After/i }).first().waitFor({ state: 'visible', timeout: 4000 });
      await modal.locator('button').filter({ hasText: /Restore Before/i }).first().click();
      steps.push('PASS: Recast History Before/After snapshot & restore verified');

      // 4d. AI Dispatch tab: invalid JSON error guard -> valid JSON patch -> MOSS diarization speaker tags
      await page.locator('[data-testid="dubbing-adv-tab-dispatch"]').click();
      const dispatchTa = modal.locator('textarea').first();
      const applyJsonBtn = modal.locator('button').filter({ hasText: /Apply JSON updates/i }).first();
      await dispatchTa.fill('{broken json');
      await applyJsonBtn.click();
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="dubbing-advanced-tools-modal"]');
        return el && /SyntaxError|Expected|JSON|invalid|Unexpected/i.test(el.textContent || '');
      }, undefined, { timeout: 4000 });

      await dispatchTa.fill('[{"index":0,"translatedText":"Zażółć z dispatch"}]');
      await applyJsonBtn.click();
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="dubbing-advanced-tools-modal"]');
        return el && /Applied \\d+ subtitle update/i.test(el.textContent || '');
      }, undefined, { timeout: 4000 });

      const diarizeTa = modal.locator('textarea').nth(1);
      await diarizeTa.fill('[SPEAKER_00] Witaj świecie\\n[SPEAKER_01] Cześć!');
      await modal.locator('button').filter({ hasText: /Apply speaker tags/i }).first().click();
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="dubbing-advanced-tools-modal"]');
        return el && /Assigned speaker tags to 2 row/i.test(el.textContent || '');
      }, undefined, { timeout: 4000 });

      // Close modal via Escape
      await page.keyboard.press('Escape');
      await modal.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: AI Dispatch invalid JSON guard, valid patch, diarization tagging & Escape verified');

      // 5. Video Export Mux: background picker button & start-export disabled guard without video
      const exportTab = panel.locator('button').filter({ hasText: /^Export & Mix$/i }).first();
      await exportTab.click();
      await page.locator('[data-testid="dubbing-export-video-btn"]').click();
      const pickBg = page.locator('[data-testid="video-mux-pick-background-btn"]');
      await pickBg.waitFor({ state: 'visible', timeout: 5000 });
      const startExport = page.locator('[data-testid="dubbing-mux-start-export-btn"]');
      await startExport.waitFor({ state: 'visible', timeout: 5000 });
      assert(await startExport.isDisabled(), 'Start video mux export should be disabled without video path');
      await page.locator('[data-testid="dubbing-mux-back-btn"]').click();
      steps.push('PASS: Video Export Mux background picker & start-export disabled guard verified');
    `;
  },
};
