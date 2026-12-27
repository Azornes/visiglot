/**
 * E2E spec: Settings -> Keyboard shortcuts (HotkeyRecorder rendering, live capture
 * with Escape cancel, real keyboard recording & clear, canonicalization, and
 * Polish AltGr conflict guard warnings + reset to default).
 */

export const spec = {
  name: 'shortcuts-and-altgr',
  description: 'Hotkeys tab, HotkeyRecorder capture/cancel, canonicalization & Polish AltGr guard',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // Open Settings -> Keyboard shortcuts
      await page.locator('aside button').filter({ hasText: /Settings/i }).last().click();
      await page.waitForTimeout(250);
      const hotkeysTab = page
        .locator('main button:visible')
        .filter({ hasText: /Keyboard shortcuts|Hotkeys|Shortcuts/i })
        .first();
      await hotkeysTab.waitFor({ state: 'visible', timeout: 5000 });
      await hotkeysTab.click();

      // Verify Handy capture controls remain visible
      await page.locator('[data-testid="capture-handy-hotkey-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="capture-handy-llm-hotkey-btn"]').waitFor({ state: 'visible', timeout: 5000 });

      // Verify all 6 HotkeyRecorder controls render cleanly with expected aria-labels
      const expectedLabels = [
        'Screen region capture (OCR)',
        'Pop-up Selection translation',
        'Translate & Replace selection',
        'Voice dictation (Dictate & Paste)',
        'Dictation + LLM Post-Process',
        'Re-paste last transcript',
      ];
      for (const label of expectedLabels) {
        await page
          .locator('[role="button"][aria-label="' + label + '"]')
          .first()
          .waitFor({ state: 'visible', timeout: 5000 });
      }
      steps.push('PASS: All 6 HotkeyRecorder controls and capture buttons rendered');

      // Use stable SettingRow wrappers (remain mounted across listening/manual edit toggles)
      const ocrRow = page
        .locator('.chatgpt-setting-row')
        .filter({ hasText: 'Screen region capture (OCR)' })
        .first();
      const repasteRow = page
        .locator('.chatgpt-setting-row')
        .filter({ hasText: 'Re-paste last transcript' })
        .first();

      // 1. Live recording mode + Escape cancel preserves existing binding
      const ocrRecorder = ocrRow.locator('[role="button"][aria-label="Screen region capture (OCR)"]').first();
      await ocrRecorder.click();
      await ocrRow.getByText('Press key combination...').waitFor({ state: 'visible', timeout: 3000 });
      await ocrRow.getByText('Listening...').waitFor({ state: 'visible', timeout: 3000 });
      await page.keyboard.press('Escape');
      await ocrRow.getByText('Listening...').waitFor({ state: 'hidden', timeout: 3000 });
      const ocrAfterEsc = await ocrRecorder.innerText();
      assert(
        ocrAfterEsc.includes('Ctrl') && ocrAfterEsc.includes('Alt') && ocrAfterEsc.includes('Q'),
        'Escape should preserve Ctrl+Alt+Q, got: ' + ocrAfterEsc
      );
      steps.push('PASS: HotkeyRecorder listening mode & Escape cancel verified');

      // 2. Real keyboard event recording on empty binding + clear
      const repasteRecorder = repasteRow.locator('[role="button"][aria-label="Re-paste last transcript"]').first();
      await repasteRecorder.click();
      await repasteRow.getByText('Listening...').waitFor({ state: 'visible', timeout: 3000 });
      await page.keyboard.press('Control+Shift+KeyK');
      await repasteRow.getByText('Listening...').waitFor({ state: 'hidden', timeout: 3000 });
      const repasteText = await repasteRow.innerText();
      assert(
        repasteText.includes('Ctrl') && repasteText.includes('Shift') && repasteText.includes('K'),
        'Expected recorded shortcut Ctrl+Shift+K, got: ' + repasteText
      );
      assert(
        !repasteText.includes('Polish character'),
        'Ctrl+Shift+K must not trigger Polish AltGr warning'
      );
      await repasteRow.locator('button[data-tooltip="Clear shortcut"], button[title="Clear shortcut"]').click();
      await repasteRow.getByText(/No shortcut set/i).waitFor({ state: 'visible', timeout: 3000 });
      steps.push('PASS: Keyboard shortcut capture (Ctrl+Shift+K) & clear verified');

      // 3. Polish AltGr guard via deterministic manual edit (OS keyboard layout independent)
      await ocrRow.locator('button[data-tooltip="Edit manually"], button[title="Edit manually"]').click();
      const manualInput = ocrRow.locator('input[placeholder="e.g. Control+Alt+Q"]');
      await manualInput.waitFor({ state: 'visible', timeout: 3000 });
      await manualInput.fill('alt+ctrl+a');
      await manualInput.press('Enter');

      await ocrRow
        .getByText("Combination conflicts with Polish character 'ą' (AltGr+A)")
        .waitFor({ state: 'visible', timeout: 3000 });
      const ocrCanonicalText = await ocrRow
        .locator('[role="button"][aria-label="Screen region capture (OCR)"]')
        .innerText();
      assert(
        ocrCanonicalText.includes('Ctrl') &&
          ocrCanonicalText.includes('Alt') &&
          ocrCanonicalText.includes('A') &&
          ocrCanonicalText.indexOf('Ctrl') < ocrCanonicalText.indexOf('Alt'),
        'Expected canonicalized Ctrl+Alt+A display order, got: ' + ocrCanonicalText
      );

      // Verify a second Polish diacritic conflict (AltGr+S -> ś)
      await ocrRow.locator('button[data-tooltip="Edit manually"], button[title="Edit manually"]').click();
      await manualInput.waitFor({ state: 'visible', timeout: 3000 });
      await manualInput.fill('Control+Alt+S');
      await manualInput.press('Enter');
      await ocrRow
        .getByText("Combination conflicts with Polish character 'ś' (AltGr+S)")
        .waitFor({ state: 'visible', timeout: 3000 });

      // Reset default restores Control+Alt+Q and clears the conflict banner
      await ocrRow.locator('button[data-tooltip^="Reset to default shortcut"], button[title^="Reset to default shortcut"]').click();
      await page.waitForTimeout(200);
      const resetText = await ocrRow.innerText();
      assert(
        !resetText.includes('Polish character'),
        'Polish AltGr warning should disappear after resetting to Ctrl+Alt+Q'
      );
      assert(
        resetText.includes('Ctrl') && resetText.includes('Alt') && resetText.includes('Q'),
        'Reset should restore Ctrl+Alt+Q, got: ' + resetText
      );
      steps.push('PASS: Polish AltGr guard (Control+Alt+A/S), canonicalization & reset verified');
    `;
  },
};
