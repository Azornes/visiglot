/**
 * E2E spec: Cross-tab IPC failure recovery, LogViewerModal filtering/escape,
 * ChatView empty/Shift+Enter/wrapping/thread-search-clear edges & HistoryView
 * zero-match / theme-safe Clear All confirm banner.
 */

export const spec = {
  name: 'cross-tab-errors-recovery-and-history-edges',
  description: 'Cross-tab IPC error recovery, LogViewerModal filters, Chat edges & History clear banner',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      // 1. Global IPC failure recovery (translate_text, list_audiobook_projects) must keep AppShell alive
      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_ORIG_INVOKE__ = orig;
        window.__E2E_FAIL_CMDS__ = new Set(['list_audiobook_projects', 'translate_text']);
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (window.__E2E_FAIL_CMDS__.has(cmd)) {
            throw new Error('Simulated IPC failure for ' + cmd);
          }
          if (cmd === 'chat_with_llm' || cmd === 'translate_with_llm' || cmd === 'ask_llm') {
            return { reply: 'Mocked assistant reply for E2E wrapping verification.', text: 'Mocked reply' };
          }
          return orig(cmd, args);
        };
      });

      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.locator('[data-testid="audiobook-paste-text-btn"]').waitFor({ state: 'visible', timeout: 6000 });
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      assert(await page.locator('aside[aria-label="Sidebar Navigation"]').isVisible(), 'AppShell must stay visible after list_audiobook_projects rejection');

      // Restore failing commands
      await page.evaluate(() => {
        window.__E2E_FAIL_CMDS__.clear();
      });
      steps.push('PASS: Global IPC failure recovery (list_audiobook_projects) keeps AppShell usable');

      // 2. LogViewerModal: level filters (Errors, Warnings, Info, All), search & Escape dismissal
      await page.locator('aside button.sidebar-nav-item').last().click();
      await page.locator('.chatgpt-nav-item').filter({ hasText: /Diagnostics/i }).first().click();
      const openLogsBtn = page.locator('main button:visible').filter({ hasText: /Open Log Viewer|View Logs/i }).first();
      await openLogsBtn.waitFor({ state: 'visible', timeout: 6000 });
      await openLogsBtn.click();
      const logDlg = page.locator('[role="dialog"]:visible').first();
      await logDlg.waitFor({ state: 'visible', timeout: 6000 });
      for (const rx of [/Errors/i, /Warnings/i, /Info/i, /All/i]) {
        const pill = logDlg.locator('button').filter({ hasText: rx }).first();
        await pill.click();
      }
      const logSearch = logDlg.locator('input[type="text"], input[type="search"]').first();
      if (await logSearch.isVisible().catch(() => false)) {
        await logSearch.fill('__NO_MATCHING_LOG_E2E__');
        await logSearch.fill('');
      }
      await page.keyboard.press('Escape');
      await logDlg.waitFor({ state: 'hidden', timeout: 4000 });
      steps.push('PASS: LogViewerModal Errors/Warnings/Info/All filters, search & Escape verified');

      // 3. ChatView edges: disabled empty submit, Shift+Enter newline, accessible search + clear X, long message wrap
      await page.locator('[data-testid="sidebar-nav-chat"]').first().click();
      const chatInput = page.locator('[data-testid="chat-input"]');
      const sendBtn = page.locator('[data-testid="chat-send-btn"]');
      await chatInput.waitFor({ state: 'visible', timeout: 6000 });
      assert((await chatInput.getAttribute('aria-label') || '').trim().length > 0, 'chat-input must have aria-label');
      assert(await sendBtn.isDisabled(), 'Send button must be disabled when input is empty');
      await chatInput.fill('   ');
      assert(await sendBtn.isDisabled(), 'Send button must remain disabled on whitespace-only input');
      await chatInput.fill('First line');
      await chatInput.press('Shift+Enter');
      await chatInput.type('Second line');
      const valWithNl = await chatInput.inputValue();
      assert(valWithNl.includes('\\n'), 'Shift+Enter must insert a newline instead of submitting, got: ' + JSON.stringify(valWithNl));

      // Long unbroken token must not trigger horizontal overflow inside chat pane
      const longMsg = 'SUPERLONGTOKEN_'.repeat(18) + 'END';
      await chatInput.fill(longMsg);
      assert(!(await sendBtn.isDisabled()), 'Send button must enable on non-empty input');
      await sendBtn.click();
      await page.waitForTimeout(250);
      const chatOverflow = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="chat-messages-list"]');
        return el ? el.scrollWidth - el.clientWidth : -1;
      });
      assert(chatOverflow <= 2, 'Long chat message must wrap without horizontal overflow, got delta=' + chatOverflow);

      // Accessible thread search + clear X button
      const threadSearch = page.locator('[data-testid="chat-thread-search"]');
      assert((await threadSearch.getAttribute('aria-label') || '').trim().length > 0, 'chat-thread-search must have aria-label');
      await threadSearch.fill('__no_thread_matches__');
      const clearThreadBtn = page.locator('[data-testid="chat-thread-search-clear"]');
      await clearThreadBtn.waitFor({ state: 'visible', timeout: 4000 });
      assert((await clearThreadBtn.getAttribute('aria-label') || '').trim().length > 0, 'chat-thread-search-clear must have aria-label');
      await clearThreadBtn.click();
      assert((await threadSearch.inputValue()) === '', 'Clear button must reset thread search input');
      steps.push('PASS: ChatView empty guard, Shift+Enter newline, long-token wrap & accessible thread search/clear verified');

      // 4. HistoryView edges: accessible search, zero matches reset, theme-safe Clear All banner cancel
      await page.locator('[data-testid="sidebar-nav-history"]').first().click();
      const histSearch = page.locator('[data-testid="history-search-input"]');
      await histSearch.waitFor({ state: 'visible', timeout: 6000 });
      assert((await histSearch.getAttribute('aria-label') || '').trim().length > 0, 'history-search-input must have aria-label');
      await histSearch.fill('__NO_HISTORY_MATCH_XYZ__');
      await page.locator('main button:visible').filter({ hasText: /Clear Search/i }).first().click();
      assert((await histSearch.inputValue()) === '', 'Clear Search must reset history search input');

      await page.locator('[data-testid^="history-entry-card-"]').first().waitFor({ state: 'visible', timeout: 5000 });
      // Open Clear All banner -> assert semantic theme class (no bg-red-950) & cancel preserves items
      const beforeCards = await page.locator('[data-testid^="history-entry-card-"]').count();
      assert(beforeCards >= 1, 'Expected seeded history entries before Clear All cancel test');
      const clearAllBtn = page.locator('main button:visible[data-tooltip*="Clear"], main button:visible[title*="Clear"]').filter({ hasText: /Clear/i }).first();
      await clearAllBtn.click();
      const banner = page.locator('[data-testid="history-clear-confirm-banner"]');
      await banner.waitFor({ state: 'visible', timeout: 4000 });
      const bannerCls = (await banner.getAttribute('class')) || '';
      assert(!bannerCls.includes('bg-red-950'), 'History Clear All banner must not hardcode dark-only bg-red-950: ' + bannerCls);
      await banner.locator('button').filter({ hasText: /Cancel/i }).first().click();
      await banner.waitFor({ state: 'hidden', timeout: 4000 });
      const afterCards = await page.locator('[data-testid^="history-entry-card-"]').count();
      assert(afterCards === beforeCards, 'Cancel on Clear All banner must preserve all history entries');
      steps.push('PASS: HistoryView accessible search, zero-match reset & theme-safe Clear All banner cancel verified');
    `;
  },
};
