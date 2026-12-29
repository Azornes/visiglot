/**
 * E2E spec: History empty-state search recovery, 1-click Explain in AI jump
 * to ChatView with populated prompt, and 1-click Send to Benchmark check.
 */

export const spec = {
  name: 'history-cross-module-and-empty',
  description: 'History empty search state, Explain-in-AI handoff & Send-to-Benchmark',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      const historyNav = page.locator('[data-testid="sidebar-nav-history"]').first();
      await historyNav.waitFor({ state: 'visible', timeout: 8000 });
      await historyNav.click();

      const searchInput = page.locator('[data-testid="history-search-input"]').first();
      await searchInput.waitFor({ state: 'visible', timeout: 8000 });
      await searchInput.fill('zzz_nonexistent_query_e2e_999');
      await page.waitForTimeout(150);
      assert(
        (await page.locator('[data-testid^="history-entry-card-"]').count()) === 0,
        'Non-matching search should hide all history cards'
      );
      await searchInput.fill('');
      await page.waitForTimeout(150);
      assert(
        (await page.locator('[data-testid^="history-entry-card-"]').count()) >= 2,
        'Clearing search should restore seeded history cards'
      );
      steps.push('PASS: History empty search state & restore verified');

      // 1-click Explain in AI jumps into Chat and submits contextual prompt
      await page.locator('[data-testid="history-explain-ai-btn-e2e-hist-1"]').first().click();
      await page.locator('[data-testid="chat-threads-sidebar"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForTimeout(300);
      const explainStreamText = await page.locator('[data-testid="chat-messages-list"]').innerText();
      assert(
        explainStreamText.includes('Ancient Dragon Shrine Gate'),
        'Explain-in-AI should submit history entry text to chat stream, got: ' + explainStreamText
      );
      steps.push('PASS: History -> Explain in AI handoff verified');

      // Return to History and verify 1-click Send to Benchmark
      await historyNav.click();
      await page.locator('[data-testid="history-add-benchmark-btn-e2e-hist-1"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="history-add-benchmark-btn-e2e-hist-1"]').click();
      await page.waitForTimeout(250);
      steps.push('PASS: History -> Send to Benchmark action triggered cleanly');
    `;
  },
};
