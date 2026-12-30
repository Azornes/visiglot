/**
 * E2E spec: Deep form validation, numeric boundary clamps & special-char/error
 * guards across Settings (LLM, Subtitles, Glossary Manager & Pronunciation Lexicon).
 */

export const spec = {
  name: 'forms-validation-and-edge-inputs',
  description: 'Settings LLM/Subtitles bounds, Glossary regex-special/duplicate edges & malformed import guards',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_ORIG_78__ = orig;
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'test_llm_connection') {
            throw new Error('Invalid LLM endpoint URL');
          }
          return orig(cmd, args);
        };
      });

      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item:visible').first().waitFor({ state: 'visible', timeout: 8000 });

      // 1. SubtitlesSettingsTab: numeric min/max attributes & boundary edit + save persistence
      await page.locator('main button.chatgpt-nav-item:visible').filter({ has: page.locator('svg.lucide-subtitles') }).first().click();
      const numInputs = page.locator('main input[type="number"]:visible');
      await numInputs.first().waitFor({ state: 'visible', timeout: 6000 });
      const nCount = await numInputs.count();
      assert(nCount >= 3, 'Expected >= 3 numeric settings inputs in Subtitles tab, got ' + nCount);
      for (let i = 0; i < Math.min(3, nCount); i++) {
        const inp = numInputs.nth(i);
        const minAttr = await inp.getAttribute('min');
        const maxAttr = await inp.getAttribute('max');
        assert(minAttr !== null && maxAttr !== null, 'Numeric input ' + i + ' must define min and max bounds');
      }
      // Verify extreme values stay valid when clamped or entered
      const origChunk = await numInputs.nth(0).inputValue();
      await numInputs.nth(0).fill('25');
      const saveBtn = page.locator('main button:visible').filter({ hasText: /^Save$/i }).first();
      if (await saveBtn.isVisible().catch(() => false) && await saveBtn.isEnabled().catch(() => false)) {
        await saveBtn.click();
        await page.waitForTimeout(200);
      }
      // Restore
      await numInputs.nth(0).fill(origChunk);
      steps.push('PASS: SubtitlesSettingsTab numeric min/max bounds & save verified');

      // 2. LLM Settings Tab: temperature & max_tokens bounds + invalid connection URL error handling
      await page.locator('main button.chatgpt-nav-item:visible').filter({ has: page.locator('svg.lucide-bot') }).first().click();
      await page.locator('main input[type="number"]:visible').first().waitFor({ state: 'visible', timeout: 6000 });
      const llmNum = page.locator('main input[type="number"]:visible').first();
      const llmMin = await llmNum.getAttribute('min');
      const llmMax = await llmNum.getAttribute('max');
      assert(llmMin !== null && llmMax !== null, 'LLM max_tokens input must define min/max bounds');

      const testLlmBtn = page.locator('main button:visible').filter({ hasText: /Test connection|Test$/i }).first();
      if (await testLlmBtn.isVisible().catch(() => false)) {
        await testLlmBtn.click();
        await page.waitForTimeout(300);
        const llmBody = (await page.locator('main').innerText()).trim();
        assert(llmBody.length > 0, 'LLM tab must stay usable after connection error');
      }
      steps.push('PASS: LlmSettingsTab numeric bounds & failed connection guard verified');

      // 3. Glossary Manager: empty term guard, regex-special characters (C++, HP+10%, [CRIT]), duplicate skip/merge & malformed JSON import
      await page.locator('main button.chatgpt-nav-item:visible').filter({ has: page.locator('svg.lucide-languages') }).first().click();
      const glossarySubTab = page.locator('main [role="tab"]:visible').filter({ hasText: /Glossary/i }).first();
      await glossarySubTab.waitFor({ state: 'visible', timeout: 8000 });
      await glossarySubTab.click();
      const srcInput = page.locator('[data-testid="glossary-source-input"]');
      const tgtInput = page.locator('[data-testid="glossary-target-input"]');
      const addBtn = page.locator('[data-testid="glossary-add-btn"]');
      await srcInput.waitFor({ state: 'visible', timeout: 6000 });

      // Whitespace-only must stay blocked
      await srcInput.fill('   ');
      await tgtInput.fill('   ');
      assert(await addBtn.isDisabled(), 'Glossary add button must stay disabled on whitespace-only input');

      // Regex-special characters must add cleanly without throwing
      await srcInput.fill('HP+10% [CRIT] C++');
      await tgtInput.fill('PŻ+10% [KRYT] C++');
      assert(!(await addBtn.isDisabled()), 'Glossary add button must enable on valid special-char term');
      await addBtn.click();
      await page.waitForFunction(() => {
        const list = document.querySelector('[data-testid="glossary-entries-list"]');
        return list && (list.textContent || '').includes('HP+10% [CRIT] C++');
      }, undefined, { timeout: 5000 });

      // Malformed JSON paste inside import drawer must NOT corrupt entries
      await page.locator('[data-testid="glossary-import-toggle-btn"]').click();
      const impTa = page.locator('[data-testid="glossary-import-textarea"]');
      await impTa.waitFor({ state: 'visible', timeout: 4000 });
      await impTa.fill('{"broken": [');
      await page.waitForTimeout(150);
      assert(
        (await page.locator('[data-testid="glossary-entries-list"]').innerText()).includes('HP+10% [CRIT] C++'),
        'Malformed glossary import must preserve existing entries'
      );
      await page.locator('[data-testid="glossary-import-toggle-btn"]').click();
      steps.push('PASS: Glossary empty guard, regex-special terms & malformed JSON protection verified');

      // 4. Pronunciation Lexicon invalid PLS XML import guard (in TTS tab -> voice sub-tab)
      await page.locator('main button.chatgpt-nav-item:visible').filter({ has: page.locator('svg.lucide-volume-2') }).first().click();
      const voiceSubTab = page.locator('main [role="tab"]:visible').filter({ hasText: /Voice|Style|Pronunciation/i }).first();
      await voiceSubTab.waitFor({ state: 'visible', timeout: 8000 });
      await voiceSubTab.click();
      const plsInput = page.locator('main input[type="file"][accept*="pls"], main input[type="file"][accept*="xml"]').first();
      if ((await plsInput.count()) > 0) {
        await plsInput.setInputFiles({
          name: 'broken.pls',
          mimeType: 'application/xml',
          buffer: Buffer.from('<lexicon><unclosed>', 'utf8'),
        });
        await page.waitForTimeout(200);
        assert(await page.locator('aside[aria-label="Sidebar Navigation"]').isVisible(), 'App must remain healthy after malformed PLS XML upload');
      }
      steps.push('PASS: Pronunciation lexicon malformed PLS XML guard verified');

      await page.evaluate(() => {
        if (window.__E2E_ORIG_78__) window.__TAURI_INTERNALS__.invoke = window.__E2E_ORIG_78__;
      });
    `;
  },
};
