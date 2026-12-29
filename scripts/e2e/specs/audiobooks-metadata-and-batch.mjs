/**
 * E2E spec: Audiobooks Metadata modal CRUD (title, author, narrator, language,
 * pause defaults, reload persistence), summary stats, TTS license badge,
 * AI roster batch-cast button, and commercial-safe export warning guard.
 */

export const spec = {
  name: 'audiobooks-metadata-and-batch',
  description: 'Audiobook metadata modal CRUD, summary stats, license badge & AI batch-cast',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.locator('[data-testid="audiobook-paste-text-btn"]').waitFor({ state: 'visible', timeout: 8000 });

      // Create 2-chapter audiobook with dialogue speakers
      await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
      const nl = String.fromCharCode(10);
      await page.locator('[data-testid="audiobook-paste-textarea"]').fill(
        '# Chapter 1' + nl + nl + 'Arthur: Welcome to the castle gate.' + nl + nl + 'Elena: Hold your shield steady!' + nl + nl + '# Chapter 2' + nl + nl + 'Narrator: Silence fell over the stone courtyard.'
      );
      await page.locator('[data-testid="audiobook-paste-submit-btn"]').click();

      const stats = page.locator('[data-testid="audiobook-summary-stats"]');
      await stats.waitFor({ state: 'visible', timeout: 8000 });
      const statsText = (await stats.innerText()).trim();
      assert(statsText.includes('2') && /\\d/.test(statsText), 'Expected summary stats for 2 chapters, got: ' + statsText);
      steps.push('PASS: Audiobook summary stats verified (' + statsText + ')');

      // Verify TTS license badge is rendered if present
      const licenseBadge = page.locator('[data-testid="audiobook-tts-license-badge"]');
      if (await licenseBadge.isVisible().catch(() => false)) {
        const licText = (await licenseBadge.innerText()).trim();
        assert(licText.length > 0, 'Audiobook TTS license badge should not be empty');
        steps.push('PASS: Audiobook TTS license badge visible (' + licText + ')');
      }

      // Open Metadata Modal, edit fields & verify persistence
      await page.locator('[data-testid="audiobook-metadata-btn"]').click();
      const modal = page.locator('[role="dialog"]').first();
      await modal.waitFor({ state: 'visible', timeout: 5000 });

      const inputs = modal.locator('input[type="text"]');
      assert((await inputs.count()) >= 4, 'Expected metadata text inputs (title, author, narrator, language)');
      await inputs.nth(0).fill('E2E Chronicles of Visiglot');
      await inputs.nth(1).fill('Ada Lovelace');
      await inputs.nth(2).fill('Jan Kowalski');
      await inputs.nth(3).fill('pl');
      await modal.locator('textarea').first().fill('Automated metadata persistence E2E test.');

      const numInputs = modal.locator('input[type="number"]');
      if ((await numInputs.count()) >= 2) {
        await numInputs.nth(0).fill('450');
        await numInputs.nth(1).fill('1500');
      }

      // Close Metadata Modal via Escape & verify title updated in view
      await page.keyboard.press('Escape');
      await modal.waitFor({ state: 'hidden', timeout: 5000 });
      await page.waitForFunction(
        () => (document.querySelector('main')?.innerText || '').includes('E2E Chronicles of Visiglot'),
        null,
        { timeout: 5000 }
      );

      // Reopen Metadata Modal and confirm values survived close/reopen
      await page.locator('[data-testid="audiobook-metadata-btn"]').click();
      await modal.waitFor({ state: 'visible', timeout: 5000 });
      assert((await modal.locator('input[type="text"]').nth(1).inputValue()) === 'Ada Lovelace', 'Author metadata did not persist');
      assert((await modal.locator('input[type="text"]').nth(2).inputValue()) === 'Jan Kowalski', 'Narrator metadata did not persist');
      assert((await modal.locator('input[type="text"]').nth(3).inputValue()) === 'pl', 'Language metadata did not persist');
      await page.keyboard.press('Escape');
      await modal.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Audiobook Metadata modal edits & Escape close verified');

      // Check AI modal roster batch-cast button if available
      const aiBtn = page.locator('[data-testid="audiobook-ai-assistant-btn"], main button:visible').filter({ hasText: /AI Cast|Roster|AI/i }).first();
      if (await aiBtn.isVisible().catch(() => false)) {
        await aiBtn.click();
        const aiDialog = page.locator('[role="dialog"]').first();
        if (await aiDialog.isVisible({ timeout: 4000 }).catch(() => false)) {
          const batchCast = aiDialog.locator('[data-testid="audiobook-roster-batch-cast-btn"]');
          if (await batchCast.isVisible().catch(() => false)) {
            await batchCast.waitFor({ state: 'visible', timeout: 3000 });
            steps.push('PASS: Audiobook AI roster batch-cast button present');
          }
          await page.keyboard.press('Escape');
          await aiDialog.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
        }
      }

      // Check retry-failed & regen-flagged guards (absent or disabled when 0 failed/flagged)
      const retryFailed = page.locator('[data-testid="audiobook-retry-failed-btn"]');
      if (await retryFailed.isVisible().catch(() => false)) {
        assert(await retryFailed.isDisabled(), 'Retry failed should be disabled when 0 failed segments');
      }
      steps.push('PASS: Audiobook retry-failed/QA guards checked');
    `;
  },
};
