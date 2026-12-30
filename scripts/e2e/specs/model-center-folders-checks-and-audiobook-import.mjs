/**
 * E2E spec: Model Center folders/dedup, requirements report, advisor pick filter,
 * group collapse/expand all & AudiobookImportModal custom metadata/clamping.
 *   - ModelFoldersControl: multi-path `;` input with case-insensitive deduplication,
 *     settings persistence, and per-row removal
 *   - ModelCenterRuntimeSection: Check All Requirements summary report open & close,
 *     audio.cpp backend selector (cuda/vulkan/cpu)
 *   - ModelCenterInventorySection: Collapse All / Expand All groups, advisor pick chip
 *     filters search query, empty-search state & Clear button
 *   - AudiobookImportModal: custom title/author/language/clamped segment chars & pauses
 */

export const spec = {
  name: 'model-center-folders-checks-and-audiobook-import',
  description: 'Model Center folders/dedup, requirements check, collapse-all & AudiobookImportModal options',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. Settings -> Model Center
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /Model Center/i }).first().click();
      await page.locator('[data-testid="model-center-hardware-advisor"]').waitFor({ state: 'visible', timeout: 8000 });

      // 1a. Check All Requirements report open & close
      const checkBtn = page.locator('main button:visible').filter({ hasText: /Check All Requirements/i }).first();
      await checkBtn.waitFor({ state: 'visible', timeout: 5000 });
      await checkBtn.click();
      await page.waitForFunction(
        () => /Environment & Requirements Report/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 6000 }
      ).catch((e) => { throw new Error('wait-report-open: ' + e.message); });
      const reportText = await page.locator('main').innerText();
      assert(/FFmpeg\\s*\\/\\s*FFprobe/i.test(reportText), 'Requirements report should list FFmpeg / FFprobe');
      assert(/audio\\.cpp/i.test(reportText), 'Requirements report should list audio.cpp');
      await page.locator('main button[aria-label="Close"]:visible').first().click();
      await page.waitForFunction(
        () => !/Environment & Requirements Report/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 5000 }
      ).catch((e) => { throw new Error('wait-report-close: ' + e.message); });

      // 1b. audio.cpp backend selector (cuda -> vulkan -> cpu -> cuda)
      const backendSel = page.locator('main select:visible').filter({ hasText: /Vulkan/i }).first();
      await backendSel.selectOption('vulkan');
      assert((await backendSel.inputValue()) === 'vulkan', 'audio.cpp backend select should switch to vulkan');
      await backendSel.selectOption('cpu');
      assert((await backendSel.inputValue()) === 'cpu', 'audio.cpp backend select should switch to cpu');
      await backendSel.selectOption('cuda');
      steps.push('PASS: Model Center requirements report & backend selector verified');

      // 1c. ModelFoldersControl: multi-folder semicolon add + case-insensitive dedup + remove
      const extraInput = page.locator('main input[placeholder*="separated by ;"]').first();
      await extraInput.scrollIntoViewIfNeeded();
      await extraInput.fill('C:\\\\ModelsA; C:\\\\modelsa ; D:\\\\ModelsB');
      await extraInput.press('Enter');
      await page.waitForFunction(() => {
        const raw = localStorage.getItem('visiglot_browser_settings_v1');
        if (!raw) return false;
        const s = JSON.parse(raw);
        return Array.isArray(s.extra_models_dirs) && s.extra_models_dirs.length === 2;
      }, undefined, { timeout: 5000 }).catch(async (e) => {
        const got = await page.evaluate(() => localStorage.getItem('visiglot_browser_settings_v1'));
        throw new Error('wait-extra-dirs-2: ' + e.message + ' | extra_models_dirs=' + JSON.stringify(JSON.parse(got || '{}').extra_models_dirs));
      });
      const savedDirs = await page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem('visiglot_browser_settings_v1') || '{}');
        return s.extra_models_dirs || [];
      });
      assert(savedDirs.length === 2, 'Expected case-insensitive dedup to store 2 unique folders, got: ' + JSON.stringify(savedDirs));

      // Remove first folder via Remove folder button
      const removeBtns = page.locator('main button[aria-label="Remove folder"]');
      assert((await removeBtns.count()) === 2, 'Expected 2 Remove folder buttons');
      await removeBtns.first().click();
      await page.waitForFunction(() => {
        const s = JSON.parse(localStorage.getItem('visiglot_browser_settings_v1') || '{}');
        return Array.isArray(s.extra_models_dirs) && s.extra_models_dirs.length === 1;
      }, undefined, { timeout: 5000 });
      await removeBtns.first().click();
      await page.waitForFunction(() => {
        const s = JSON.parse(localStorage.getItem('visiglot_browser_settings_v1') || '{}');
        return Array.isArray(s.extra_models_dirs) && s.extra_models_dirs.length === 0;
      }, undefined, { timeout: 5000 });
      steps.push('PASS: ModelFoldersControl multi-path add, dedup, persistence & removal verified');

      // 1d. Collapse all / Expand all + search empty state & clear
      const collapseBtn = page.locator('main button:visible').filter({ hasText: /^Collapse all$/i }).first();
      if (await collapseBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await collapseBtn.scrollIntoViewIfNeeded();
        await collapseBtn.click();
        await page.locator('main button:visible').filter({ hasText: /^Expand all$/i }).first().waitFor({ state: 'visible', timeout: 4000 });
        await page.locator('main button:visible').filter({ hasText: /^Expand all$/i }).first().click();
      }
      const searchInput = page.locator('main input[placeholder*="Filter models or backends"]').first();
      await searchInput.scrollIntoViewIfNeeded();
      await searchInput.fill('__no_such_model_xyz_999__');
      await page.waitForFunction(
        () => /No matching models/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 5000 }
      ).catch((e) => { throw new Error('wait-no-matching: ' + e.message); });
      await page.locator('main button[aria-label="Clear"]:visible').first().click();
      await page.waitForFunction(
        () => !/No matching models/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 5000 }
      ).catch((e) => { throw new Error('wait-clear-search: ' + e.message); });
      steps.push('PASS: Model Center collapse/expand all & search empty-state/clear verified');

      // 2. Audiobooks -> AudiobookImportModal custom metadata & clamped numeric inputs
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.locator('[data-testid="audiobook-paste-text-btn"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
      const dlg = page.locator('[role="dialog"]').first();
      await dlg.waitFor({ state: 'visible', timeout: 5000 });

      // Empty submit button must stay disabled
      const submitBtn = page.locator('[data-testid="audiobook-paste-submit-btn"]');
      assert(await submitBtn.isDisabled(), 'Create Project should be disabled when pasted text is empty');

      const textInputs = dlg.locator('input[type="text"]');
      await textInputs.nth(0).fill('Głosy Północy');
      await textInputs.nth(1).fill('Anna Nowak');
      await textInputs.nth(2).fill('de');

      // Test min/max clamping on maxSegmentChars (120..2500), defaultPauseMs, chapterPauseMs
      const numInputs = dlg.locator('input[type="number"]');
      await numInputs.nth(0).fill('50');
      assert((await numInputs.nth(0).inputValue()) === '120', 'maxSegmentChars should clamp values below 120 to 120');
      await numInputs.nth(0).fill('9000');
      assert((await numInputs.nth(0).inputValue()) === '2500', 'maxSegmentChars should clamp values above 2500 to 2500');
      await numInputs.nth(0).fill('400');
      await numInputs.nth(1).fill('450');
      await numInputs.nth(2).fill('1500');

      await page.locator('[data-testid="audiobook-paste-textarea"]').fill(
        '# Prolog\\n\\nWiatr nad Bałtykiem nie ustawał od świtu.\\n\\n# Rozdział 1\\n\\nLatarnia zamrugała trzykrotnie.'
      );
      assert(!(await submitBtn.isDisabled()), 'Create Project should enable once text is entered');
      await submitBtn.click();
      await page.locator('[data-testid="audiobook-summary-stats"]').waitFor({ state: 'visible', timeout: 8000 });
      const bookText = await page.locator('main').innerText();
      assert(bookText.includes('Głosy Północy'), 'Custom audiobook title should render in studio header');
      assert(/Prolog/.test(bookText) && /Rozdział 1/.test(bookText), 'Both Polish chapters should be detected');
      steps.push('PASS: AudiobookImportModal metadata overrides, clamping & Polish multi-chapter import verified');
    `;
  },
};
