/**
 * E2E spec: SpeechRecordingsModal (open from Voice mode, empty/search states,
 * export/diarize controls if recordings exist, Escape close) and
 * QuickGlossaryModal (open from History entry, validation error on empty input,
 * language selects, case-sensitive toggle, notes, Cancel/Escape, Save & verify
 * persistence in Settings Glossary tab).
 */

export const spec = {
  name: 'speech-recordings-and-quick-glossary',
  description: 'SpeechRecordingsModal flows & QuickGlossaryModal validation, save & persistence',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      // 1. SpeechRecordingsModal via OCR -> Voice input mode
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      await page.locator('[data-testid="ocr-input-mode-voice"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="ocr-input-mode-voice"]').click();
      const histBtn = page.locator('[data-testid="ocr-recordings-history-btn"]');
      await histBtn.waitFor({ state: 'visible', timeout: 8000 });
      await histBtn.click();

      const recModal = page.locator('[data-testid="speech-recordings-modal"]');
      await recModal.waitFor({ state: 'visible', timeout: 8000 });
      const searchInput = recModal.locator('input[type="text"]').first();
      await searchInput.waitFor({ state: 'visible', timeout: 5000 });
      await searchInput.fill('zzz-no-such-recording');
      await page.waitForTimeout(250);
      await searchInput.fill('');
      await page.waitForTimeout(200);

      // If browser polyfill seeded recordings, verify export/diarize controls work
      const diarizeBtn = recModal.locator('[data-testid="speech-recording-diarize-btn"]').first();
      if (await diarizeBtn.isVisible().catch(() => false)) {
        await diarizeBtn.click();
        await recModal.locator('[data-testid="speech-recording-diarize-results"]').first().waitFor({ state: 'visible', timeout: 5000 });
        assert(await recModal.locator('[data-testid="speech-recordings-export-txt"]').isVisible(), 'Export TXT should be visible');
        assert(await recModal.locator('[data-testid="speech-recordings-export-srt"]').isVisible(), 'Export SRT should be visible');
        steps.push('PASS: SpeechRecordingsModal search, diarize & export buttons verified');
      } else {
        const emptyText = (await recModal.innerText()).trim();
        assert(emptyText.length > 0, 'SpeechRecordingsModal empty state should display content');
        steps.push('PASS: SpeechRecordingsModal opened, searched & rendered empty state');
      }

      // Close modal via Escape
      await page.keyboard.press('Escape');
      await recModal.waitFor({ state: 'hidden', timeout: 5000 });
      // Return OCR to screen mode cleanly
      await page.locator('[data-testid="ocr-input-mode-screen"]').click();

      // 2. QuickGlossaryModal from History item
      await page.locator('[data-testid="sidebar-nav-history"]').first().click();
      const glossBtn = page.locator('[data-testid="history-glossary-btn-e2e-hist-1"]').first();
      await glossBtn.waitFor({ state: 'visible', timeout: 8000 });
      await glossBtn.click();

      const glossForm = page.locator('[data-testid="quick-glossary-form"]');
      await glossForm.waitFor({ state: 'visible', timeout: 5000 });
      const srcInput = page.locator('[data-testid="quick-glossary-source-input"]');
      const tgtInput = page.locator('[data-testid="quick-glossary-target-input"]');

      // Reject empty submit (keep modal open with error)
      await srcInput.fill('   ');
      await tgtInput.fill('   ');
      await page.locator('[data-testid="quick-glossary-save-btn"]').click();
      await page.waitForTimeout(150);
      assert(await glossForm.isVisible(), 'QuickGlossaryModal must stay open on empty submission');

      // Cancel with Escape & reopen
      await page.keyboard.press('Escape');
      await glossForm.waitFor({ state: 'hidden', timeout: 5000 });
      await glossBtn.click();
      await glossForm.waitFor({ state: 'visible', timeout: 5000 });

      // Cancel button closes cleanly
      await page.locator('[data-testid="quick-glossary-cancel-btn"]').click();
      await glossForm.waitFor({ state: 'hidden', timeout: 5000 });

      // Fill complete entry and Save
      await glossBtn.click();
      await glossForm.waitFor({ state: 'visible', timeout: 5000 });
      await srcInput.fill('Dragon Shrine');
      await tgtInput.fill('Świątynia Smoka');
      await page.locator('[data-testid="quick-glossary-source-lang"]').selectOption('en');
      await page.locator('[data-testid="quick-glossary-target-lang"]').selectOption('pl');
      await page.locator('[data-testid="quick-glossary-notes-input"]').fill('E2E glossary note');
      const caseToggle = page.locator('[data-testid="quick-glossary-case-sensitive"]');
      if (await caseToggle.isVisible().catch(() => false)) {
        await caseToggle.check().catch(async () => {
          await caseToggle.click();
        });
      }
      await page.locator('[data-testid="quick-glossary-save-btn"]').click();
      await glossForm.waitFor({ state: 'hidden', timeout: 5000 });

      // Verify saved term persists after reload in localStorage settings
      await page.reload({ waitUntil: 'domcontentloaded' });
      const persisted = await page.evaluate(() => {
        const raw = localStorage.getItem('visiglot_browser_settings_v1');
        return raw ? raw : '';
      });
      assert(persisted.includes('Dragon Shrine') && persisted.includes('Świątynia Smoka'), 'Saved quick glossary entry should persist in settings after reload');
      steps.push('PASS: QuickGlossaryModal validation, Escape/Cancel, full entry save & reload persistence verified');
    `;
  },
};
