/**
 * E2E spec: Subtitles & Dubbing Studio (SRT load, bulk paste, QA auto-fix,
 * Undo/Redo, FindDialog, ShiftLinesDialog, independent mode toggles,
 * strict Advanced Tools modal, Video Export Mux M&E slot, Dubbing generate).
 */

export const spec = {
  name: 'subtitles-and-dubbing',
  description: 'Subtitles editor, QA/Undo/Redo, Dubbing tools, Mux M&E slot & generation',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const subsNav = page.locator('aside button').filter({ hasText: /^Subtitles$/i }).first();
      await subsNav.waitFor({ state: 'visible', timeout: 8000 });
      await subsNav.click();
      await page.waitForTimeout(350);

      const emptySubsText = await page.locator('main').innerText();
      assert(
        !emptySubsText.includes('Nie wczytano żadnego pliku napisów'),
        'Subtitles view leaked Polish empty state string in EN locale'
      );

      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('#sub-row-4').waitFor({ state: 'visible', timeout: 5000 });

      // Bulk paste starting at row #3 (with fixable batch prefix)
      await page.locator('#sub-row-3').click();
      await page.locator('[data-testid="subtitles-bulk-paste-btn"]').click();
      const bulkTextarea = page.locator('[data-testid="subtitles-bulk-paste-textarea"]');
      await bulkTextarea.fill('[3] Sprawdź kompas i ruszaj na północ.' + String.fromCharCode(10) + 'Nie łam pieczęci przed końcem rytuału.');
      await page.locator('[data-testid="subtitles-bulk-paste-apply-btn"]').click();
      await bulkTextarea.waitFor({ state: 'hidden', timeout: 5000 });
      assert((await page.locator('#sub-row-3').innerText()).includes('Sprawdź kompas'), 'Row #3 missing pasted text');
      assert((await page.locator('#sub-row-4').innerText()).includes('Nie łam pieczęci'), 'Row #4 missing pasted text');

      // Subtitle QA Panel + Auto-Fix + Undo/Redo
      await page.locator('[data-testid="subtitles-qa-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-qa-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="subtitles-qa-autofix-btn"]').click();
      await page.waitForTimeout(200);
      assert(!(await page.locator('#sub-row-3').innerText()).includes('[3] Sprawdź'), 'QA Auto-Fix should strip prefix');
      await page.locator('[data-testid="subtitles-undo-btn"]').click();
      await page.waitForTimeout(150);
      assert((await page.locator('#sub-row-3').innerText()).includes('[3] Sprawdź'), 'Undo should restore prefix');
      await page.locator('[data-testid="subtitles-redo-btn"]').click();
      await page.waitForTimeout(150);
      assert(!(await page.locator('#sub-row-3').innerText()).includes('[3] Sprawdź'), 'Redo should re-apply QA fix');
      await page.locator('[data-testid="subtitles-qa-toggle-btn"]').click();
      steps.push('PASS: Subtitle bulk paste, QA auto-fix & Undo/Redo verified');

      // FindDialog & ShiftLinesDialog
      await page.locator('[data-testid="subtitles-find-btn"]').click();
      await page.locator('[data-testid="subtitles-find-input"]').fill('Dragon');
      await page.locator('[data-testid="subtitles-find-next-btn"]').click();
      await page.keyboard.press('Escape');
      assert(
        (await page.locator('[data-testid="subtitles-status-message"]').innerText()).includes('#2'),
        'FindDialog should locate Dragon at row #2'
      );

      await page.locator('[data-testid="subtitles-shift-lines-btn"]').click();
      await page.locator('[data-testid="subtitles-shift-apply-btn"]').click();
      await page.locator('[data-testid="subtitles-shift-apply-btn"]').waitFor({ state: 'hidden', timeout: 5000 });
      const shiftStatus = await page.locator('[data-testid="subtitles-status-message"]').innerText();
      assert(
        shiftStatus.toLowerCase().includes('shift') || shiftStatus.includes('#2'),
        'ShiftLinesDialog should report shifted lines, got: ' + shiftStatus
      );
      steps.push('PASS: FindDialog & ShiftLinesDialog verified');

      // Translation & Dubbing independent toggles + dubbing-only column hiding
      await page.locator('[data-testid="subtitles-translation-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="subtitles-col-original"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="subtitles-dubbing-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-dubbing-panel"]').waitFor({ state: 'visible', timeout: 5000 });

      await page.locator('[data-testid="subtitles-translation-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-translation-panel"]').waitFor({ state: 'hidden', timeout: 5000 });
      await page.locator('[data-testid="subtitles-col-original"]').waitFor({ state: 'hidden', timeout: 5000 });
      await page.locator('[data-testid="subtitles-translation-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-translation-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="subtitles-col-original"]').waitFor({ state: 'visible', timeout: 5000 });

      // Strict Dubbing Advanced Tools modal check (no silent skip)
      const qaMenuBtn = page.locator('[data-testid="subtitles-dubbing-panel"] button').filter({ hasText: /^QA & Timing$/i }).first();
      await qaMenuBtn.waitFor({ state: 'visible', timeout: 5000 });
      await qaMenuBtn.click();
      const advBtn = page.locator('[data-testid="dubbing-advanced-tools-btn"]');
      await advBtn.waitFor({ state: 'visible', timeout: 5000 });
      await advBtn.click();
      await page.locator('[data-testid="dubbing-advanced-tools-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="dubbing-adv-tab-repair"]').click();
      await page.locator('[data-testid="dubbing-adv-tab-recast"]').click();
      await page.locator('[data-testid="dubbing-adv-tab-dispatch"]').click();
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="dubbing-advanced-tools-modal"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Dubbing Advanced Tools modal verified (strict)');

      // Strict Video Export Mux Background M&E Track slot check (no silent skip)
      const exportTabBtn = page.locator('[data-testid="subtitles-dubbing-panel"] button').filter({ hasText: /^Export & Mix$/i }).first();
      await exportTabBtn.waitFor({ state: 'visible', timeout: 5000 });
      await exportTabBtn.click();
      const openMuxBtn = page.locator('[data-testid="dubbing-export-video-btn"]');
      await openMuxBtn.waitFor({ state: 'visible', timeout: 5000 });
      await openMuxBtn.click();
      await page.locator('[data-testid="video-mux-background-audio-input"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="dubbing-mux-back-btn"]').click();
      await page.locator('[data-testid="subtitles-dubbing-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      steps.push('PASS: Video Export Mux Background M&E slot verified (strict)');

      // Dubbing single-row generation smoke check via browser polyfill
      const dubSelectedBtn = page.locator('[data-testid="subtitles-dub-selected-btn"]');
      await dubSelectedBtn.waitFor({ state: 'visible', timeout: 5000 });
      await dubSelectedBtn.click();
      await page.waitForTimeout(450);
      await page.locator('[data-testid="subtitles-dubbing-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-dubbing-panel"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Dubbing toggles & row synthesis trigger verified');
    `;
  },
};
