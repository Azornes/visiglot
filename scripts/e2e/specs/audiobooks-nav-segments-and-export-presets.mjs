/**
 * E2E spec: Audiobooks deep navigation, segment controls & export presets:
 *   - 2-chapter import via Paste Text modal with Polish diacritics
 *   - Next/Previous chapter nav buttons inside AudiobookSegmentList
 *   - Filter chips (Missing/Ready/Warnings/All), segment search & empty filter state
 *   - TTS text override editor, pauseAfterMs edit & Add segment
 *   - Toolbar TTS engine pill -> Settings jump, Library/Chapters toggle & generate menu
 *   - Export modal workflow presets (ACX/YouTube/Podcast/Archive), AI disclosure Switch & SRT/VTT export
 */

export const spec = {
  name: 'audiobooks-nav-segments-and-export-presets',
  description: 'Audiobook chapter prev/next nav, segment filters/override, TTS jump & export presets',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.locator('[data-testid="audiobook-paste-text-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });

      // 1. Import 2-chapter audiobook with Polish diacritics
      await page.locator('[data-testid="audiobook-paste-text-btn"]').first().click();
      const ta = page.locator('[data-testid="audiobook-paste-textarea"]');
      await ta.waitFor({ state: 'visible', timeout: 5000 });
      await ta.fill('# Rozdział 1\\n\\nZażółć gęślą jaźń w pierwszym rozdziale.\\n\\n# Rozdział 2\\n\\nDrugi rozdział sprawdza nawigację wstecz i dalej.');
      await page.locator('[data-testid="audiobook-paste-submit-btn"]').click();
      await page.locator('[data-testid="audiobook-segment-0"]').waitFor({ state: 'visible', timeout: 8000 });
      steps.push('PASS: Imported 2-chapter Polish audiobook via Paste modal');

      // 2. Next/Previous chapter navigation buttons inside segment list
      const nextChBtn = page.locator('[data-testid="audiobook-next-chapter-btn"]');
      await nextChBtn.scrollIntoViewIfNeeded();
      await nextChBtn.waitFor({ state: 'visible', timeout: 5000 });
      await nextChBtn.click();
      await page.waitForFunction(() => {
        const vals = Array.from(document.querySelectorAll('main textarea')).map((el) => el.value || '').join('\\n');
        return vals.includes('Drugi rozdział') || (document.querySelector('main')?.innerText || '').includes('Drugi rozdział');
      }, undefined, { timeout: 5000 });
      const prevChBtn = page.locator('[data-testid="audiobook-prev-chapter-btn"]');
      await prevChBtn.scrollIntoViewIfNeeded();
      await prevChBtn.waitFor({ state: 'visible', timeout: 5000 });
      await prevChBtn.click();
      await page.waitForFunction(() => {
        const vals = Array.from(document.querySelectorAll('main textarea')).map((el) => el.value || '').join('\\n');
        return vals.includes('Zażółć gęślą') || (document.querySelector('main')?.innerText || '').includes('Zażółć gęślą');
      }, undefined, { timeout: 5000 });
      steps.push('PASS: Next/Previous chapter nav buttons verified');

      // 3. Segment filter chips, search & empty match state
      const readyChip = page.locator('main button').filter({ hasText: /^Ready \\(\\d+\\)$/i }).first();
      await readyChip.click();
      await page.waitForFunction(() => (document.querySelector('main')?.innerText || '').includes('No segments match'), undefined, { timeout: 4000 });
      const allChip = page.locator('main button').filter({ hasText: /^All \\(\\d+\\)$/i }).first();
      await allChip.click();
      await page.locator('[data-testid="audiobook-segment-0"]').waitFor({ state: 'visible', timeout: 4000 });

      const segSearch = page.locator('main input[placeholder*="Search text"]').first();
      await segSearch.fill('nonexistent-xyz-999');
      await page.waitForFunction(() => (document.querySelector('main')?.innerText || '').includes('No segments match'), undefined, { timeout: 4000 });
      await segSearch.fill('');
      await page.locator('[data-testid="audiobook-segment-0"]').waitFor({ state: 'visible', timeout: 4000 });
      steps.push('PASS: Segment filter chips, search & empty filter state verified');

      // 4. TTS text override, pause edit & Add segment
      const seg0 = page.locator('[data-testid="audiobook-segment-0"]');
      await seg0.locator('button').filter({ hasText: /TTS text override/i }).click();
      const overrideTa = seg0.locator('textarea[placeholder*="phonetic"], textarea[placeholder*="expanded"]').first();
      await overrideTa.waitFor({ state: 'visible', timeout: 4000 });
      await overrideTa.fill('Za-zolc ges-la jazn.');
      const pauseInput = seg0.locator('input[type="number"]').first();
      await pauseInput.fill('750');
      assert((await pauseInput.inputValue()) === '750', 'Expected segment pause to update to 750');

      const segCountBefore = await page.locator('[data-testid^="audiobook-segment-"]').count();
      await page.locator('main button').filter({ hasText: /^Add segment$/i }).first().click();
      await page.waitForFunction((before) => document.querySelectorAll('[data-testid^="audiobook-segment-"]').length === before + 1, segCountBefore, { timeout: 5000 });
      steps.push('PASS: Segment TTS override, pauseAfterMs edit & Add segment verified');

      // 5. Toolbar: Import file btn present, Generate options menu, TTS engine pill jump
      assert(await page.locator('[data-testid="audiobook-import-file-btn"]').isVisible(), 'Import file button should be visible');
      const moreGenBtn = page.locator('button[aria-label="More generation options"]');
      await moreGenBtn.click();
      await page.locator('main button').filter({ hasText: /Generate active chapter/i }).waitFor({ state: 'visible', timeout: 4000 });
      await page.locator('main button').filter({ hasText: /Regenerate all segments/i }).waitFor({ state: 'visible', timeout: 4000 });
      // Close menu by clicking toggle again
      await moreGenBtn.click();

      await page.locator('[data-testid="audiobook-tts-engine-btn"]').click();
      await page.locator('main button.chatgpt-nav-item').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.locator('[data-testid="audiobook-export-btn"]').waitFor({ state: 'visible', timeout: 8000 });
      steps.push('PASS: Generate dropdown menu & TTS engine pill jump to Settings verified');

      // 6. Export modal: all 4 workflow presets, AI disclosure Switch, SRT/VTT & Escape
      await page.locator('[data-testid="audiobook-export-btn"]').click();
      const exportDialog = page.locator('[role="dialog"]').filter({ hasText: /Export Audiobook/i }).first();
      await exportDialog.waitFor({ state: 'visible', timeout: 6000 });

      await exportDialog.locator('button').filter({ hasText: /YouTube MP4/i }).click();
      await page.waitForFunction(() => document.querySelector('[data-testid="audiobook-export-mastering-select"]')?.value === 'broadcast', { timeout: 3000 });
      await exportDialog.locator('button').filter({ hasText: /Podcast MP3/i }).click();
      await page.waitForFunction(() => document.querySelector('[data-testid="audiobook-export-mastering-select"]')?.value === 'voice-clean', { timeout: 3000 });
      await exportDialog.locator('button').filter({ hasText: /Archive WAV/i }).click();
      await page.waitForTimeout(100);
      await exportDialog.locator('button').filter({ hasText: /ACX \\/ Audible/i }).click();
      await page.waitForFunction(() => document.querySelector('[data-testid="audiobook-export-mastering-select"]')?.value === 'voice-warm', { timeout: 3000 });

      const aiToggle = page.locator('[data-testid="audiobook-export-ai-disclosure-toggle"]');
      const aiInput = aiToggle.locator('input[role="switch"]');
      const aiBefore = await aiInput.isChecked();
      await aiToggle.click();
      assert((await aiInput.isChecked()) !== aiBefore, 'AI disclosure switch should toggle');
      await aiToggle.click();

      // Export SRT & VTT client-side downloads should run with 0 errors
      await exportDialog.locator('button').filter({ hasText: /^Export SRT$/i }).click();
      await exportDialog.locator('button').filter({ hasText: /^Export VTT$/i }).click();

      await page.keyboard.press('Escape');
      await exportDialog.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Export modal workflow presets, AI disclosure switch, SRT/VTT & Escape verified');
    `;
  },
};
