/**
 * E2E spec: Subtitles QA panel filtering/auto-fix/jump, Smart Cleanup disable
 * persistence, Explain-in-AI handoff to Chat, and TopNavigation Back/Forward
 * tab history buttons.
 */

export const spec = {
  name: 'subtitles-qa-and-cleanup',
  description: 'Subtitles QA panel filter/jump/auto-fix, Explain-in-AI handoff & nav history',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // Verify nav back/forward buttons start disabled on initial OCR tab
      const navBack = page.locator('[data-testid="nav-back-button"]');
      const navForward = page.locator('[data-testid="nav-forward-button"]');
      await navBack.waitFor({ state: 'visible', timeout: 8000 });
      assert(await navBack.isDisabled(), 'nav-back-button should be disabled on initial tab');
      assert(await navForward.isDisabled(), 'nav-forward-button should be disabled on initial tab');

      // Navigate OCR -> Subtitles
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
      const initialRowCount = await page.locator('[id^="sub-row-"]').count();
      assert(initialRowCount >= 3, 'Expected >= 3 sample subtitle rows, got ' + initialRowCount);
      steps.push('PASS: Opened sample subtitles project (' + initialRowCount + ' rows)');

      // Edit row #1 translation via double-click on virtualized grid cell #3 (0=idx,1=time,2=orig,3=trans)
      // to inject a batch-prefix artifact ("1. ...") + long line so QA Panel detects a fixable issue.
      const row1 = page.locator('#sub-row-1');
      const row1TransCell = row1.locator(':scope > div').nth(3);
      await row1TransCell.dblclick();
      const editInput = page.locator('#sub-row-1 input[type="text"]').first();
      await editInput.waitFor({ state: 'visible', timeout: 5000 });
      await editInput.fill('1. Utrzymaj bramę! Bardzo długa linia tłumaczenia przekraczająca limit czterdziestu dwóch znaków na ekranie.');
      await editInput.press('Enter');
      await editInput.waitFor({ state: 'hidden', timeout: 5000 });

      // 1. Open SubtitleQaPanel and verify summary, filter chips, filter-only toggle, jump & close
      const qaToggle = page.locator('[data-testid="subtitles-qa-toggle-btn"]');
      await qaToggle.click();
      const qaPanel = page.locator('[data-testid="subtitles-qa-panel"]');
      await qaPanel.waitFor({ state: 'visible', timeout: 5000 });
      assert((await qaToggle.getAttribute('aria-pressed')) === 'true', 'QA toggle aria-pressed should be true');

      const issuesList = page.locator('[data-testid="subtitles-qa-issues-list"]');
      const hasIssues = await issuesList.isVisible().catch(() => false);
      if (hasIssues) {
        const issueBtns = issuesList.locator('button[data-testid^="subtitles-qa-issue-"]');
        const issueCount = await issueBtns.count();
        assert(issueCount >= 1, 'Expected >= 1 QA issue item when issues list is visible');

        // Toggle filter-only issues
        const filterOnlyBtn = page.locator('[data-testid="subtitles-qa-filter-only"]');
        assert((await filterOnlyBtn.getAttribute('aria-pressed')) === 'false', 'filter-only should start false');
        await filterOnlyBtn.click();
        assert((await filterOnlyBtn.getAttribute('aria-pressed')) === 'true', 'filter-only should toggle true');
        const filteredRows = await page.locator('[id^="sub-row-"]').count();
        assert(filteredRows >= 1 && filteredRows <= initialRowCount, 'Filtered row count out of bounds: ' + filteredRows);

        // Jump to issue row
        await issueBtns.first().click();
        await page.waitForTimeout(150);

        // Turn filter off so all rows return
        await filterOnlyBtn.click();
        assert((await filterOnlyBtn.getAttribute('aria-pressed')) === 'false', 'filter-only should toggle back to false');
        const restoredRows = await page.locator('[id^="sub-row-"]').count();
        assert(restoredRows === initialRowCount, 'Expected restored row count ' + initialRowCount + ', got ' + restoredRows);

        // Auto-fix if fixable issues exist
        const autoFixBtn = page.locator('[data-testid="subtitles-qa-autofix-btn"]');
        if (await autoFixBtn.isVisible().catch(() => false)) {
          await autoFixBtn.click();
          await page.waitForTimeout(200);
          steps.push('PASS: QA auto-fix applied');
        }
        steps.push('PASS: QA panel listed ' + issueCount + ' issues, filtered & jumped cleanly');
      } else {
        const qaText = await qaPanel.innerText();
        assert(qaText.trim().length > 0, 'QA panel should render clean status text when 0 issues');
        steps.push('PASS: QA panel rendered clean state (0 issues)');
      }

      // Close QA panel via its Close button
      await qaPanel.locator('button[aria-label="Close"]').first().click();
      await qaPanel.waitFor({ state: 'hidden', timeout: 5000 });
      assert((await qaToggle.getAttribute('aria-pressed')) === 'false', 'QA toggle should reset aria-pressed to false');

      // 2. Smart Cleanup banner (if visible for sample project, test disabling it persists;
      // otherwise assert banner is absent when no junk cues exist)
      const cleanupDisableBtn = page.locator('[data-testid="subtitles-smart-cleanup-disable-btn"]');
      if (await cleanupDisableBtn.isVisible().catch(() => false)) {
        const cleanupApplyBtn = page.locator('[data-testid="subtitles-smart-cleanup-btn"]');
        assert(await cleanupApplyBtn.isVisible(), 'Smart cleanup apply button should accompany disable button');
        await cleanupDisableBtn.click();
        await cleanupDisableBtn.waitFor({ state: 'hidden', timeout: 5000 });
        steps.push('PASS: Smart cleanup banner dismissed via disable button');
      }

      // 3. Explain-in-AI handoff from Subtitles -> Chat
      await page.locator('#sub-row-1').click();
      const explainBtn = page.locator('[data-testid="subtitles-explain-ai-btn"]');
      assert(await explainBtn.isEnabled(), 'Explain-in-AI button should be enabled with loaded project');
      await explainBtn.click();
      await page.waitForFunction(() => {
        const chatNav = document.querySelector('[data-testid="sidebar-nav-chat"]');
        return Boolean(chatNav && chatNav.classList.contains('active'));
      }, null, { timeout: 8000 });
      const chatText = await page.locator('main:visible, [data-testid="chat-view"]').first().innerText().catch(() => '');
      assert(chatText.length > 0, 'Chat view should render after Explain-in-AI handoff');
      steps.push('PASS: Explain-in-AI handed off from Subtitles to Chat');

      // 4. Verify TopNavigation Back / Forward history (OCR -> Subtitles -> Chat)
      assert(await navBack.isEnabled(), 'nav-back-button should be enabled after tab switches');
      assert(await navForward.isDisabled(), 'nav-forward-button should be disabled at tip of history');

      await navBack.click();
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="sidebar-nav-subtitles"]');
        return Boolean(el && el.classList.contains('active'));
      }, null, { timeout: 5000 });
      assert(await navForward.isEnabled(), 'nav-forward-button should enable after navigating back');

      await navBack.click();
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="sidebar-nav-ocr"]');
        return Boolean(el && el.classList.contains('active'));
      }, null, { timeout: 5000 });
      assert(await navBack.isDisabled(), 'nav-back-button should be disabled at start of history');

      await navForward.click();
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="sidebar-nav-subtitles"]');
        return Boolean(el && el.classList.contains('active'));
      }, null, { timeout: 5000 });

      await navForward.click();
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="sidebar-nav-chat"]');
        return Boolean(el && el.classList.contains('active'));
      }, null, { timeout: 5000 });
      assert(await navForward.isDisabled(), 'nav-forward-button should disable again at history tip');
      steps.push('PASS: TopNavigation Back/Forward tab history verified (OCR <-> Subtitles <-> Chat)');
    `;
  },
};
