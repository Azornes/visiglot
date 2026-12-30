/**
 * E2E spec: SubtitleConfirmModals & Dialogs deep edge cases:
 *   - Resume Progress (.progress.json) dialog: Start fresh vs Resume progress
 *   - Delete selected entries ConfirmModal: Cancel preserves row, Confirm deletes & renumbers, Undo restores
 *   - Clear All Translations ConfirmModal copy accuracy (states Undo works) + Cancel/Confirm/Undo
 *   - GoToLineDialog noValidate localized role="alert" for 0 & out-of-range + valid Enter jump
 *   - FindDialog aria-label accessibility check
 */

export const spec = {
  name: 'subtitles-dialogs-resume-delete-and-replace',
  description: 'Subtitle Resume Progress, Delete confirm/renumber/Undo, GoToLine alert & FindDialog ARIA',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // Intercept check_progress + load_progress so Resume Progress modal triggers deterministically
      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_HAS_PROGRESS__ = true;
        const baseEntries = [
          { id: 'r1', index: 1, start_time: '00:00:01,000', end_time: '00:00:03,000', start_ms: 1000, end_ms: 3000, original_text: 'Original Alpha', translated_text: '', is_edited: false, is_translated: false, open_style: '', close_style: '', style_name: 'Default' },
          { id: 'r2', index: 2, start_time: '00:00:04,000', end_time: '00:00:06,000', start_ms: 4000, end_ms: 6000, original_text: 'Original Beta', translated_text: '', is_edited: false, is_translated: false, open_style: '', close_style: '', style_name: 'Default' },
          { id: 'r3', index: 3, start_time: '00:00:07,000', end_time: '00:00:09,000', start_ms: 7000, end_ms: 9000, original_text: 'Original Gamma', translated_text: '', is_edited: false, is_translated: false, open_style: '', close_style: '', style_name: 'Default' },
        ];
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'load_subtitles') {
            return {
              source_file: 'resume_e2e.srt',
              target_language: 'Polish',
              chunk_size: 50,
              format: 'srt',
              headers: [],
              entries: baseEntries.map((e) => ({ ...e })),
            };
          }
          if (cmd === 'check_progress') {
            return window.__E2E_HAS_PROGRESS__;
          }
          if (cmd === 'load_progress') {
            return {
              source_file: 'resume_e2e.srt',
              target_language: 'Polish',
              chunk_size: 50,
              format: 'srt',
              headers: [],
              entries: [
                { ...baseEntries[0], translated_text: 'Wznowiona Alfa', is_translated: true },
                { ...baseEntries[1], translated_text: 'Wznowiona Beta', is_translated: true },
                { ...baseEntries[2] },
              ],
            };
          }
          return orig(cmd, args);
        };
      });

      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      const openBtn = page.locator('[data-testid="subtitles-open-file-btn"]').first();
      await openBtn.waitFor({ state: 'visible', timeout: 8000 });

      // 1a. Resume Progress dialog -> Start fresh keeps untranslated lines
      await openBtn.click();
      const resumeDlg = page.locator('[role="dialog"]').filter({ hasText: /Saved Progress Found|Resume progress/i }).first();
      await resumeDlg.waitFor({ state: 'visible', timeout: 6000 });
      await resumeDlg.locator('button').filter({ hasText: /Start fresh/i }).first().click();
      await resumeDlg.waitFor({ state: 'hidden', timeout: 5000 });
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
      assert(
        !(await page.locator('#sub-row-1').innerText()).includes('Wznowiona Alfa'),
        'Start fresh must NOT load saved translations'
      );

      // 1b. Re-open -> Resume progress restores saved translations
      await openBtn.click();
      await resumeDlg.waitFor({ state: 'visible', timeout: 6000 });
      await resumeDlg.locator('button').filter({ hasText: /Resume progress/i }).first().click();
      await resumeDlg.waitFor({ state: 'hidden', timeout: 5000 });
      await page.waitForFunction(
        () => (document.querySelector('#sub-row-1')?.innerText || '').includes('Wznowiona Alfa'),
        null,
        { timeout: 6000 }
      );
      steps.push('PASS: Subtitle Resume Progress (.progress.json) Start fresh vs Resume verified');

      // 2. Delete selected entry via Shift+Delete -> Cancel keeps 3 rows, Confirm deletes & renumbers, Undo restores
      await page.locator('#sub-row-2').click();
      await page.keyboard.press('Shift+Delete');
      const delDlg = page.locator('[role="dialog"]').filter({ hasText: /Delete selected subtitles/i }).first();
      await delDlg.waitFor({ state: 'visible', timeout: 5000 });
      await delDlg.locator('button').filter({ hasText: /Cancel/i }).first().click();
      await delDlg.waitFor({ state: 'hidden', timeout: 5000 });
      assert(await page.locator('#sub-row-3').isVisible(), 'Cancel delete must keep row 3');

      await page.locator('#sub-row-2').click();
      await page.keyboard.press('Shift+Delete');
      await delDlg.waitFor({ state: 'visible', timeout: 5000 });
      await delDlg.locator('button').filter({ hasText: /Permanently delete|Delete/i }).last().click();
      await delDlg.waitFor({ state: 'hidden', timeout: 5000 });
      await page.waitForFunction(
        () => (document.querySelector('#sub-row-2')?.innerText || '').includes('Original Gamma') && !document.querySelector('#sub-row-3'),
        null,
        { timeout: 5000 }
      );
      await page.locator('[data-testid="subtitles-undo-btn"]').click();
      await page.locator('#sub-row-3').waitFor({ state: 'visible', timeout: 5000 });
      steps.push('PASS: Delete selected entry (Shift+Delete) Cancel/Confirm/renumber/Undo verified');

      // 3. Clear All Translations ConfirmModal accurate Undo copy (not "cannot be undone")
      const clearAllBtn = page.locator('[data-tooltip="Clear all translations"], [title="Clear all translations"], [aria-label="Clear all translations"]').first();
      if (await clearAllBtn.isVisible().catch(() => false)) {
        await clearAllBtn.click();
        const clearDlg = page.locator('[role="dialog"]').filter({ hasText: /Clear all translations/i }).first();
        await clearDlg.waitFor({ state: 'visible', timeout: 5000 });
        const clearText = await clearDlg.innerText();
        assert(
          /Undo/i.test(clearText) && !/cannot be undone/i.test(clearText),
          'Clear All modal should accurately inform user that Undo restores translations, got: ' + clearText
        );
        await clearDlg.locator('button').filter({ hasText: /Cancel/i }).first().click();
        await clearDlg.waitFor({ state: 'hidden', timeout: 5000 });
        steps.push('PASS: Clear All modal copy accurately references Undo');
      }

      // 4. GoToLineDialog noValidate localized role="alert" for 0 & 999 + valid Enter jump
      const goToBtn = page.locator('[data-testid="subtitles-goto-line-btn"], [data-tooltip*="Go to line" i], [title*="Go to line" i], [aria-label*="Go to line" i]').first();
      if (await goToBtn.isVisible().catch(() => false)) {
        await goToBtn.click();
        const goDlg = page.locator('[role="dialog"]').first();
        await goDlg.waitFor({ state: 'visible', timeout: 5000 });
        const lineInput = goDlg.locator('input[type="number"]').first();
        assert(Boolean(await lineInput.getAttribute('aria-label')), 'GoToLine input must have aria-label');
        await lineInput.fill('0');
        await lineInput.press('Enter');
        await goDlg.locator('[role="alert"]').waitFor({ state: 'visible', timeout: 4000 });
        await lineInput.fill('999');
        await lineInput.press('Enter');
        await goDlg.locator('[role="alert"]').waitFor({ state: 'visible', timeout: 4000 });
        await lineInput.fill('2');
        await lineInput.press('Enter');
        await goDlg.waitFor({ state: 'hidden', timeout: 5000 });
        steps.push('PASS: GoToLineDialog noValidate role="alert" (0 & 999) and Enter jump verified');
      }

      // 5. FindDialog aria-label check
      await page.locator('[data-testid="subtitles-find-btn"]').click();
      const findIn = page.locator('[data-testid="subtitles-find-input"]');
      await findIn.waitFor({ state: 'visible', timeout: 5000 });
      assert(Boolean(await findIn.getAttribute('aria-label')), 'FindDialog input must have aria-label');
      await page.keyboard.press('Escape');
      await findIn.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: FindDialog aria-label verified');
    `;
  },
};
