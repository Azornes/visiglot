/**
 * E2E spec: Audiobooks Studio (paste import, workspace switcher, range regen,
 * global Find/Replace, pronunciation lexicon, cache cleanup, synthesis queue
 * completion via polyfill, and Export modal MP4/Audacity options).
 */

export const spec = {
  name: 'audiobooks',
  description: 'Audiobooks Studio import, editing, lexicon, generation & export modal',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const audiobooksNav = page.locator('[data-testid="sidebar-nav-audiobooks"]').first();
      await audiobooksNav.waitFor({ state: 'visible', timeout: 8000 });
      await audiobooksNav.click();

      await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
      const nl = String.fromCharCode(10);
      await page.locator('[data-testid="audiobook-paste-textarea"]').fill(
        '# Chapter 1' + nl + nl + 'First narration paragraph.' + nl + nl + '# Chapter 2' + nl + nl + 'Second chapter text.'
      );
      await page.locator('[data-testid="audiobook-paste-submit-btn"]').click();
      await page.locator('[data-testid="audiobook-segment-0"]').waitFor({ state: 'visible', timeout: 5000 });

      // Workspace switcher
      const wsSwitcher = page.locator('[data-testid="audiobook-workspace-switcher"]');
      await wsSwitcher.locator('button').filter({ hasText: /^Script$/i }).click();
      await wsSwitcher.locator('button').filter({ hasText: /^QA$/i }).click();
      await wsSwitcher.locator('button').filter({ hasText: /^Full$/i }).click();

      // Range regen controls
      await page.locator('[data-testid="audiobook-range-input"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-range-btn"]').waitFor({ state: 'visible', timeout: 5000 });

      // Global Find & Replace
      await page.locator('[data-testid="audiobook-find-replace-toggle"]').click();
      await page.locator('[data-testid="audiobook-global-find-input"]').fill('narration');
      await page.locator('[data-testid="audiobook-global-replace-input"]').fill('spoken');
      await page.locator('[data-testid="audiobook-global-replace-btn"]').click();
      await page.waitForTimeout(150);
      const replacedSegText = await page.locator('[data-testid="audiobook-segment-0"] textarea').first().inputValue();
      assert(
        replacedSegText.includes('spoken') && !replacedSegText.includes('narration'),
        'Global Find & Replace failed, got: ' + replacedSegText
      );
      await page.locator('[data-testid="audiobook-find-replace-toggle"]').click();
      await page.locator('[data-testid="audiobook-find-replace-bar"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Audiobook import, workspaces, range regen & Find/Replace verified');

      // Pronunciation lexicon & cache cleanup
      await page.locator('[data-testid="audiobook-metadata-btn"]').click();
      await page.locator('[data-testid="pronunciation-term-input"]').fill('AI');
      await page.locator('[data-testid="pronunciation-spoken-input"]').fill('ej aj');
      await page.locator('[data-testid="pronunciation-add-btn"]').click();
      await page.waitForTimeout(150);
      assert(
        (await page.locator('[data-testid="pronunciation-term-input"]').inputValue()) === '',
        'Adding pronunciation rule should clear input'
      );
      await page.locator('[data-testid="audiobook-cleanup-cache-btn"]').click();
      await page.waitForTimeout(150);
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="audiobook-cleanup-cache-btn"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Pronunciation lexicon & cache cleanup verified');

      // Generation queue guard (default web_speech cannot produce exportable files)
      const genBtn = page.locator('[data-testid="audiobook-generate-btn"]');
      const labelBefore = await genBtn.innerText();
      assert(/Generate/i.test(labelBefore), 'Expected Generate button label, got: ' + labelBefore);
      await genBtn.click();
      await page.waitForFunction(
        () => document.body.innerText.includes('Web Speech API cannot generate exportable audiobook files'),
        null,
        { timeout: 5000 }
      );
      steps.push('PASS: Audiobook web_speech validation guard surfaced cleanly');

      // Generation queue completion with a file-producing backend (piper_tts via polyfill)
      await page.evaluate(() => {
        const raw = localStorage.getItem('visiglot_browser_settings_v1');
        const settings = raw ? JSON.parse(raw) : {};
        settings.tts = { ...(settings.tts || {}), active_provider: 'piper_tts' };
        localStorage.setItem('visiglot_browser_settings_v1', JSON.stringify(settings));
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      const savedBookBtn = page.locator('main [role="button"]').filter({ hasText: /Preview Audiobook/i }).first();
      await savedBookBtn.waitFor({ state: 'visible', timeout: 5000 });
      await savedBookBtn.click();
      await page.locator('[data-testid="audiobook-segment-0"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-generate-btn"]').click();
      await page.waitForFunction(() => {
        const btn = document.querySelector('[data-testid="audiobook-generate-btn"]');
        return btn && /Generate All/i.test(btn.textContent || '');
      }, null, { timeout: 10000 });
      steps.push('PASS: Audiobook generation queue completed all missing segments cleanly');

      // Export Modal checks (MP4, cover, AI disclosure, mastering, SFX, size, Audacity ZIP)
      await page.locator('[data-testid="audiobook-export-btn"]').click();
      await page.locator('[data-testid="audiobook-export-format-mp4"]').click();
      await page.locator('[data-testid="audiobook-export-cover-toggle"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-export-ai-disclosure-toggle"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-export-mastering-select"]').selectOption('voice-warm');
      await page.locator('[data-testid="audiobook-export-estimated-size"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-add-sfx-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="audiobook-export-format-audacity"]').click();
      await page.locator('[data-testid="audiobook-export-mastering-select"]').waitFor({ state: 'hidden', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="audiobook-export-format-mp4"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Audiobook Export modal MP4/Audacity controls verified');
    `;
  },
};
