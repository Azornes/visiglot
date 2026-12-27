/**
 * E2E spec: History (search, provider filter, pin/favorites, tags, export menu,
 * Quick Glossary, TextSelectionToolbar), AI Assistant Chat, and Benchmarks
 * (Polish TTS catalog card, Snapshot Diff, Markdown Report, History & Trends SVG).
 */

export const spec = {
  name: 'history-chat-benchmarks',
  description: 'History management, Chat threads, Benchmarks Diff/Markdown/Trends',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      // History view
      const historyNav = page.locator('aside button').filter({ hasText: /History/i }).first();
      await historyNav.click();
      const historySearch = page.locator('[data-testid="history-search-input"]').first();
      await historySearch.waitFor({ state: 'visible', timeout: 8000 });
      await historySearch.fill('Dragon');
      await page.waitForTimeout(150);
      const searchedText = await page.locator('main').innerText();
      assert(
        searchedText.includes('Ancient Dragon Shrine Gate') &&
          !searchedText.includes('Critical Strike Damage +45%'),
        'History search should filter to Dragon entry'
      );
      await historySearch.fill('');
      await page.waitForTimeout(150);

      const deepLChip = page.locator('[data-testid="history-filter-provider-DeepL"]').first();
      await deepLChip.click();
      await page.waitForTimeout(150);
      const providerText = await page.locator('main').innerText();
      assert(
        providerText.includes('Critical Strike Damage +45%') &&
          !providerText.includes('Ancient Dragon Shrine Gate'),
        'History provider filter should isolate DeepL entries'
      );
      await deepLChip.click();

      const pinBtn = page.locator('[data-testid="history-pin-btn-e2e-hist-2"]').first();
      await pinBtn.click();
      assert((await pinBtn.getAttribute('aria-pressed')) === 'true', 'Pin button should be pressed');
      const favFilterBtn = page.locator('[data-testid="history-filter-favorites"]').first();
      await favFilterBtn.click();
      await page.waitForTimeout(150);
      const favText = await page.locator('main').innerText();
      assert(
        favText.includes('Critical Strike Damage +45%') &&
          !favText.includes('Ancient Dragon Shrine Gate'),
        'Favorites filter should show only pinned entries'
      );
      await favFilterBtn.click();

      // Tags + remove tag (strict)
      await page.locator('[data-testid="history-add-tag-btn-e2e-hist-1"]').first().click();
      const tagInput = page.locator('[data-testid="history-tag-input-e2e-hist-1"]').first();
      await tagInput.fill('rpg');
      await tagInput.press('Enter');
      const rpgTagChip = page.locator('[data-testid="history-filter-tag-rpg"]').first();
      await rpgTagChip.waitFor({ state: 'visible', timeout: 5000 });
      await rpgTagChip.click();
      await page.waitForTimeout(150);
      const tagText = await page.locator('main').innerText();
      assert(
        tagText.includes('Ancient Dragon Shrine Gate') &&
          !tagText.includes('Critical Strike Damage +45%'),
        'Tag filter should isolate #rpg entries'
      );
      await rpgTagChip.click();

      // Export dropdown
      await page.locator('[data-testid="history-export-menu-btn"]').first().click();
      await page.locator('[data-testid="history-export-menu"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="history-export-markdown"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.locator('[data-testid="history-export-csv"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.locator('[data-testid="history-export-anki"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.locator('[data-testid="history-export-menu-btn"]').first().click();

      const removeRpgTagBtn = page.locator('button[aria-label*="rpg" i]').first();
      await removeRpgTagBtn.waitFor({ state: 'visible', timeout: 5000 });
      await removeRpgTagBtn.click();

      // 1-click Quick Glossary from History
      await page.locator('[data-testid="history-glossary-btn-e2e-hist-2"]').first().click();
      await page.locator('[data-testid="quick-glossary-form"]').waitFor({ state: 'visible', timeout: 5000 });
      assert(
        (await page.locator('[data-testid="quick-glossary-source-input"]').inputValue()) ===
          'Critical Strike Damage +45%',
        'History Quick Glossary should pre-fill source'
      );
      assert(
        (await page.locator('[data-testid="quick-glossary-target-input"]').inputValue()) ===
          'Obrażenia Krytyczne +45%',
        'History Quick Glossary should pre-fill target'
      );
      await page.locator('[data-testid="quick-glossary-save-btn"]').click();
      await page.locator('[data-testid="quick-glossary-form"]').waitFor({ state: 'hidden', timeout: 5000 });

      // Text Selection Action Toolbar
      await page.locator('[data-testid="history-entry-card-e2e-hist-1"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.evaluate(() => {
        const el = document.querySelector('[data-testid="history-source-text-e2e-hist-1"]');
        if (!el) throw new Error('Missing history-source-text-e2e-hist-1');
        const textNode = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
        if (!textNode || !textNode.textContent) throw new Error('Missing text node');
        const range = document.createRange();
        range.setStart(textNode, 0);
        range.setEnd(textNode, Math.min(14, textNode.textContent.length));
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 400, clientY: 300 }));
      });
      const selToolbar = page.locator('[data-testid="text-selection-toolbar"]');
      await selToolbar.waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="selection-bar-glossary"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.locator('[data-testid="selection-bar-explain"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.locator('[data-testid="selection-bar-tts"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.locator('[data-testid="selection-bar-copy"]').waitFor({ state: 'visible', timeout: 3000 });
      await page.keyboard.press('Escape');
      await selToolbar.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: History search, filter, pin, tags, export, Quick Glossary & selection bar verified');

      // AI Assistant Chat
      const chatNav = page.locator('aside button').filter({ hasText: /AI Assistant|Chat/i }).first();
      await chatNav.click();
      await page.locator('[data-testid="chat-threads-sidebar"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="chat-new-thread-btn"]').click();
      const threadSearch = page.locator('[data-testid="chat-thread-search"]');
      await threadSearch.fill('Explain');
      await threadSearch.fill('');

      const chatInput = page.locator('[data-testid="chat-input"]').first();
      await page.locator('[data-testid="chat-channel-tab-grok"]').click();
      await page.locator('[data-testid="chat-channel-tab-chatgpt"]').click();
      await page.locator('[data-testid="chat-template-donghua"]').click();
      const filledPrompt = await chatInput.inputValue();
      assert(filledPrompt.trim().length > 5, 'Chat template should populate prompt');
      await page.locator('[data-testid="chat-send-btn"]').click();
      await page.waitForTimeout(350);
      assert(
        (await page.locator('[data-testid="chat-messages-list"]').innerText()).includes(
          filledPrompt.trim().slice(0, 18)
        ),
        'Chat stream should contain sent prompt'
      );
      steps.push('PASS: AI Assistant Chat threads, channels, template & send verified');

      // Benchmarks
      const benchNav = page.locator('aside button').filter({ hasText: /Benchmarks/i }).first();
      await benchNav.click();
      await page.locator('[data-testid="polish-tts-catalog-card"]').waitFor({ state: 'visible', timeout: 8000 });
      const benchMainText = await page.locator('main').innerText();
      assert(
        !benchMainText.includes('Wiarygodność') &&
          !benchMainText.includes('Brak wyników') &&
          !benchMainText.includes('Średni błąd'),
        'Benchmarks leaked Polish labels in EN locale'
      );
      await page.locator('[data-testid="polish-tts-run-benchmark-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="polish-tts-verify-whisper-toggle"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="polish-tts-export-json-btn"]').waitFor({ state: 'visible', timeout: 5000 });

      await page.locator('[data-testid="open-snapshot-diff-btn"]').first().click();
      await page.locator('[data-testid="snapshot-diff-modal-body"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="snapshot-capture-baseline-btn"]').click();
      await page.locator('[data-testid="snapshot-diff-results"]').waitFor({ state: 'visible', timeout: 5000 });

      await page.locator('[data-testid="snapshot-modal-tab-markdown"]').click();
      assert(
        (await page.locator('[data-testid="snapshot-markdown-preview"]').innerText()).includes('# Visiglot'),
        'Markdown report should contain # Visiglot header'
      );

      await page.locator('[data-testid="snapshot-modal-tab-trends"]').click();
      await page.locator('[data-testid="benchmark-trends-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="trends-run-label-input"]').fill('E2E Run #1');
      await page.locator('[data-testid="trends-save-run-btn"]').click();
      await page.locator('[data-testid="trends-runs-list"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="benchmark-trends-panel"] svg[role="img"]').first().waitFor({ state: 'visible', timeout: 5000 });
      const svgCount = await page.locator('[data-testid="benchmark-trends-panel"] svg[role="img"]').count();
      assert(svgCount >= 4, 'Expected >= 4 SVG sparklines, got: ' + svgCount);
      await page.keyboard.press('Escape');
      steps.push('PASS: Benchmarks Polish TTS card, Snapshot Diff, Markdown & ' + svgCount + ' SVG sparklines verified');
    `;
  },
};
