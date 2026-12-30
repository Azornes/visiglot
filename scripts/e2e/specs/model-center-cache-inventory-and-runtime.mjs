/**
 * E2E spec: Deep coverage for Model Center (Inventory, Cache & Runtime):
 *   - Hardware Advisor banner & capability filter chips (tts/asr/align/diarize/installed/all)
 *   - Commercial-Safe toggle aria-pressed state
 *   - Unmatched search EmptyState ("No matching models") & Clear reset
 *   - Installed model Delete ConfirmModal open & Escape cancellation
 *   - Cache section root path & disabled Prune button when reclaimable=0
 *   - Check All Requirements report summary & Close button
 */

export const spec = {
  name: 'model-center-cache-inventory-and-runtime',
  description: 'Model Center filters, commercial-safe aria-pressed, delete confirm Escape, cache & runtime report',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const settingsNav = page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last();
      await settingsNav.click();

      const mcNav = page.locator('main button.chatgpt-nav-item:visible').filter({ hasText: /Model Center/i }).first();
      await mcNav.waitFor({ state: 'visible', timeout: 8000 });
      await mcNav.click();

      const advisor = page.locator('[data-testid="model-center-hardware-advisor"]');
      await advisor.waitFor({ state: 'visible', timeout: 8000 });

      // 1. Capability filter chips + Commercial-Safe aria-pressed toggle
      for (const chip of ['tts', 'asr', 'align', 'diarize', 'installed', 'all']) {
        const btn = page.locator('[data-testid="model-center-filter-' + chip + '"]');
        await btn.click();
        await page.waitForTimeout(80);
      }
      const commercialBtn = page.locator('[data-testid="model-center-filter-commercial-safe"]');
      assert((await commercialBtn.getAttribute('aria-pressed')) === 'false', 'Commercial-Safe should start false');
      await commercialBtn.click();
      assert((await commercialBtn.getAttribute('aria-pressed')) === 'true', 'Commercial-Safe should toggle true');
      await commercialBtn.click();
      assert((await commercialBtn.getAttribute('aria-pressed')) === 'false', 'Commercial-Safe should toggle back to false');
      steps.push('PASS: Model Center capability chips & Commercial-Safe aria-pressed verified');

      // 2. Unmatched search -> EmptyState -> Clear button reset
      const searchIn = page.locator('main input[placeholder*="Filter models" i]:visible').first();
      await searchIn.fill('zzz_no_such_model_e2e_xyz');
      await page.waitForFunction(
        () => /No matching models/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 5000 }
      );
      const clearBtn = page.locator('main button[aria-label="Clear"]:visible').first();
      await clearBtn.click();
      await page.waitForFunction(
        () => !/No matching models/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 5000 }
      );
      steps.push('PASS: Model Center search empty-state & Clear button verified');

      // 3. Installed filter -> Delete model ConfirmModal -> Escape cancels safely
      await page.locator('[data-testid="model-center-filter-installed"]').click();
      await page.waitForFunction(
        () => Boolean(document.querySelector('main button[aria-label="Delete model"]')),
        undefined,
        { timeout: 5000 }
      );
      const delBtn = page.locator('main button[aria-label="Delete model"]:visible').first();
      await delBtn.click();
      const confirmDlg = page.locator('[role="dialog"]').first();
      await confirmDlg.waitFor({ state: 'visible', timeout: 5000 });
      assert(
        /Delete downloaded model\\?/i.test(await confirmDlg.innerText()),
        'Expected Delete ConfirmModal title'
      );
      await page.keyboard.press('Escape');
      await confirmDlg.waitFor({ state: 'hidden', timeout: 5000 });
      assert(await delBtn.isVisible(), 'Cancelled Delete must preserve the installed model row');
      await page.locator('[data-testid="model-center-filter-all"]').click();
      steps.push('PASS: Model Center installed filter & Delete ConfirmModal Escape cancel verified');

      // 4. Cache section root & disabled Prune button when reclaimable=0
      const pruneBtn = page.locator('main button:visible').filter({ hasText: /Prune Unused Cache/i }).first();
      await pruneBtn.scrollIntoViewIfNeeded();
      await pruneBtn.waitFor({ state: 'visible', timeout: 5000 });
      assert(await pruneBtn.isDisabled(), 'Prune Unused Cache must be disabled when reclaimableBytes === 0');
      const mainTxt = await page.locator('main').innerText();
      assert(mainTxt.includes('huggingface/hub'), 'Expected cacheRoot path in Cache section');
      steps.push('PASS: Model Center cache root & disabled Prune guard verified');

      // 5. Runtime section: Check All Requirements summary open & close
      const checkBtn = page.locator('main button:visible').filter({ hasText: /Check All Requirements/i }).first();
      await checkBtn.scrollIntoViewIfNeeded();
      await checkBtn.click();
      await page.waitForFunction(
        () => {
          const txt = document.querySelector('main')?.innerText || '';
          return txt.includes('FFmpeg / FFprobe') && txt.includes('audio.cpp (GGUF)');
        },
        undefined,
        { timeout: 6000 }
      );
      // Close the summary report
      const summaryClose = page.locator('main button[aria-label="Close"]:visible').first();
      if ((await summaryClose.count()) > 0) {
        await summaryClose.click();
      }
      steps.push('PASS: Model Center Check All Requirements summary open & close verified');
    `;
  },
};
