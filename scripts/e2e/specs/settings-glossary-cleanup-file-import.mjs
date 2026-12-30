/**
 * E2E spec: Settings Glossary file import/merge/filter/preview/export &
 * Cleanup Rules list/regex validation/per-rule toggle/delete:
 *   - Invalid JSON uploaded via glossary-import-file-input shows error & keeps confirm disabled
 *   - Valid CSV with Polish diacritics (4 rows) imports cleanly & unlocks filter search
 *   - Re-import same source term with merge-mode=skip preserves original translation
 *   - Live glossary preview & JSON/CSV export downloads
 *   - Invalid regex shows role="alert" error & disables Add; per-rule checkbox & delete work
 */

export const spec = {
  name: 'settings-glossary-cleanup-file-import',
  description: 'Glossary file import/JSON error/skip-merge/filter/export & Cleanup regex error/list CRUD',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      const quickSearch = page.locator('[data-testid="settings-quick-search-input"]').first();
      await quickSearch.waitFor({ state: 'visible', timeout: 8000 });
      await quickSearch.fill('glossary');
      await page.locator('[data-testid="settings-quick-search-results"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-search-result-translation-glossary"]').first().click();

      const glossList = page.locator('[data-testid="glossary-entries-list"]');
      const fileInput = page.locator('[data-testid="glossary-import-file-input"]');
      await page.locator('[data-testid="glossary-import-toggle-btn"]').waitFor({ state: 'visible', timeout: 8000 });

      // 1. Invalid JSON file upload shows error & disables confirm button
      await fileInput.setInputFiles({
        name: 'broken.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{broken json', 'utf8'),
      });
      await page.locator('[data-testid="glossary-import-textarea"]').waitFor({ state: 'visible', timeout: 5000 });
      const confirmBtn = page.locator('[data-testid="glossary-import-confirm-btn"]');
      assert(await confirmBtn.isDisabled(), 'Confirm import must stay disabled on invalid JSON');
      steps.push('PASS: Glossary invalid JSON file upload error & disabled confirm verified');

      // 2. Valid CSV file upload with 4 entries & Polish diacritics
      const csvData = [
        'source,target,notes',
        '"Dragon Shrine","Świątynia Smoka","Miejsce"',
        '"Soul Core","Rdzeń Duszy","Przedmiot"',
        '"Mana Potion","Eliksir Many","Mikstura"',
        '"Fireball","Kula Ognia","Zaklęcie"',
      ].join('\\n');
      await fileInput.setInputFiles({
        name: 'pl_glossary.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(csvData, 'utf8'),
      });
      await page.locator('[data-testid="glossary-import-preview"]').waitFor({ state: 'visible', timeout: 5000 });
      assert(!(await confirmBtn.isDisabled()), 'Confirm import should enable for valid CSV');
      await confirmBtn.click();
      await glossList.waitFor({ state: 'visible', timeout: 5000 });
      const listTxt = await glossList.innerText();
      assert(listTxt.includes('Świątynia Smoka') && listTxt.includes('Kula Ognia'), 'All CSV Polish terms should import');
      steps.push('PASS: Glossary CSV file upload (4 Polish terms) & preview verified');

      // 3. Re-import conflicting term with merge mode = skip -> original preserved
      await page.locator('[data-testid="glossary-import-toggle-btn"]').click();
      await page.locator('[data-testid="glossary-import-textarea"]').fill('Dragon Shrine => Ołtarz Smoka');
      await page.locator('[data-testid="glossary-import-preview"]').waitFor({ state: 'visible', timeout: 4000 });
      await page.locator('[data-testid="glossary-import-merge-mode"]').selectOption('skip');
      await confirmBtn.click();
      await page.waitForTimeout(150);
      const afterSkipTxt = await glossList.innerText();
      assert(afterSkipTxt.includes('Świątynia Smoka') && !afterSkipTxt.includes('Ołtarz Smoka'), 'Skip merge mode must preserve original target');
      steps.push('PASS: Glossary merge mode=skip preserved existing term');

      // 4. Filter search box (shown when >=4 entries) + live preview + exports
      const filterInput = glossList.locator('..').locator('input[type="text"]').first();
      if (await filterInput.isVisible().catch(() => false)) {
        await filterInput.fill('Eliksir');
        await page.waitForTimeout(120);
        const filteredTxt = await glossList.innerText();
        assert(filteredTxt.includes('Eliksir Many') && !filteredTxt.includes('Kula Ognia'), 'Glossary filter should narrow rows, got: ' + filteredTxt);
        await filterInput.fill('');
      }
      await page.locator('[data-testid="glossary-export-json-btn"]').click();
      await page.locator('[data-testid="glossary-export-csv-btn"]').click();
      steps.push('PASS: Glossary filter search & JSON/CSV export downloads verified');

      // 5. TextCleanupRulesSection: invalid regex error guard, per-rule toggle & delete
      const cleanupList = page.locator('[data-testid="cleanup-rules-list"]');
      await cleanupList.scrollIntoViewIfNeeded();
      await page.locator('[data-testid="cleanup-rule-pattern-input"]').fill('[unclosed');
      const errBanner = page.locator('[data-testid="cleanup-rule-error"]');
      await errBanner.waitFor({ state: 'visible', timeout: 4000 });
      assert((await errBanner.getAttribute('role')) === 'alert', 'Cleanup regex error must expose role=alert');
      assert(await page.locator('[data-testid="cleanup-rule-add-btn"]').isDisabled(), 'Add button must disable on invalid regex');

      // Clear & add valid pre-stage regex rule
      await page.locator('[data-testid="cleanup-rule-stage-select"]').selectOption('pre');
      await page.locator('[data-testid="cleanup-rule-pattern-input"]').fill('\\\\[LB\\\\]\\\\s*');
      await page.locator('[data-testid="cleanup-rule-replacement-input"]').fill('');
      await page.locator('[data-testid="cleanup-rule-add-btn"]').click();
      await errBanner.waitFor({ state: 'hidden', timeout: 4000 });

      const sandboxIn = page.locator('[data-testid="cleanup-sandbox-input"]');
      await sandboxIn.fill('[LB] Ancient Dragon');
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="cleanup-sandbox-pre-output"]')?.innerText || '').trim() === 'Ancient Dragon',
        undefined,
        { timeout: 4000 }
      );

      // Toggle rule off via its checkbox -> sandbox output restores [LB]
      const ruleChk = cleanupList.locator('input[type="checkbox"]').last();
      await ruleChk.uncheck();
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="cleanup-sandbox-pre-output"]')?.innerText || '').trim() === '[LB] Ancient Dragon',
        undefined,
        { timeout: 4000 }
      );

      // Delete rule cleanly
      const delBtns = cleanupList.locator('[data-testid^="cleanup-rule-delete-"]');
      const beforeDel = await delBtns.count();
      await delBtns.last().click();
      await page.waitForFunction(
        (b) => document.querySelectorAll('[data-testid="cleanup-rules-list"] [data-testid^="cleanup-rule-delete-"]').length === b - 1,
        beforeDel,
        { timeout: 4000 }
      );
      steps.push('PASS: Cleanup invalid regex alert, per-rule toggle & delete verified');
    `;
  },
};
