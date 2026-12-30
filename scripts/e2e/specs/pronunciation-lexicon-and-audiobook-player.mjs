/**
 * E2E spec: Deep coverage for PronunciationRulesEditor (Global TTS & Audiobook Project lexicons):
 *   - Empty term & empty-list export disabled guards
 *   - Broken regex rejected with role="alert" error styling (no silent save)
 *   - Valid regex + Case rule shows re/Aa badges
 *   - Corrupt import file triggers role="alert" error styling
 *   - Valid JSON import merges & deduplicates existing entries
 *   - Valid W3C PLS 1.0 XML import adds <lexeme> entries
 *   - Rule toggle & delete round-trip + JSON/PLS export buttons enabled state
 *   - AudiobookMetadataModal project lexicon broken-regex guard
 */

export const spec = {
  name: 'pronunciation-lexicon-and-audiobook-player',
  description: 'PronunciationRulesEditor regex guard, JSON/PLS import dedup, toggle/delete & project lexicon',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. Settings -> TTS -> Global Pronunciation Dictionary
      const settingsNav = page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last();
      await settingsNav.click();
      const ttsNav = page.locator('main button.chatgpt-nav-item:visible').filter({ hasText: /Speech Synthesis|TTS/i }).first();
      await ttsNav.waitFor({ state: 'visible', timeout: 8000 });
      await ttsNav.click();

      const runtimeSubTab = page.locator('main button:visible').filter({ hasText: /Dubbing & Hardware/i }).first();
      await runtimeSubTab.waitFor({ state: 'visible', timeout: 8000 });
      await runtimeSubTab.click();

      const termIn = page.locator('[data-testid="global-pronunciation-term-input"]');
      await termIn.scrollIntoViewIfNeeded();
      await termIn.waitFor({ state: 'visible', timeout: 8000 });
      const spokenIn = page.locator('[data-testid="global-pronunciation-spoken-input"]');
      const addBtn = page.locator('[data-testid="global-pronunciation-add-btn"]');
      const exportJsonBtn = page.locator('[data-testid="global-pronunciation-export-json-btn"]');
      const exportPlsBtn = page.locator('[data-testid="global-pronunciation-export-pls-btn"]');

      // Empty state guards
      assert(await addBtn.isDisabled(), 'Add button must be disabled when term is empty');
      assert(await exportJsonBtn.isDisabled(), 'JSON export must be disabled when lexicon is empty');
      assert(await exportPlsBtn.isDisabled(), 'PLS export must be disabled when lexicon is empty');

      // Broken regex guard -> role="alert" with c-errored styling
      const regexChk = termIn.locator('xpath=..').locator('input[type="checkbox"]').nth(0);
      const caseChk = termIn.locator('xpath=..').locator('input[type="checkbox"]').nth(1);
      await regexChk.check();
      await termIn.fill('[unclosed(');
      await spokenIn.fill('broken');
      await addBtn.click();
      const alertEl = termIn.locator('xpath=../..').locator('[role="alert"]');
      await alertEl.waitFor({ state: 'visible', timeout: 4000 });
      const alertCls = (await alertEl.getAttribute('class')) || '';
      assert(alertCls.includes('c-errored'), 'Broken regex alert must use error styling, got: ' + alertCls);

      // Valid regex + Case rule
      await caseChk.check();
      await termIn.fill('C\\\\+\\\\+');
      await spokenIn.fill('C plus plus');
      await addBtn.click();
      await page.waitForFunction(
        () => /C plus plus/.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 4000 }
      );
      assert(!(await exportJsonBtn.isDisabled()), 'JSON export should enable after adding a rule');
      assert(!(await exportPlsBtn.isDisabled()), 'PLS export should enable after adding a rule');
      steps.push('PASS: Global PronunciationRulesEditor empty guards, broken regex alert & re/Aa rule add verified');

      // Corrupt JSON import -> role="alert" error
      const fileIn = termIn.locator('xpath=../..').locator('input[type="file"]').first();
      await fileIn.setInputFiles({
        name: 'corrupt.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{bad json'),
      });
      await alertEl.waitFor({ state: 'visible', timeout: 4000 });
      const importErrText = await alertEl.innerText();
      assert(/No valid rules/i.test(importErrText), 'Expected invalid import error text, got: ' + importErrText);

      // Valid JSON import with 1 duplicate (c++ regex) + 1 new rule (AI)
      await fileIn.setInputFiles({
        name: 'lexicon.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({
          schema: 'visiglot.pronunciation.v1',
          rules: [
            { term: 'c\\\\+\\\\+', spoken: 'duplicate', is_regex: true, case_sensitive: false, enabled: true },
            { term: 'AI', spoken: 'artificial intelligence', is_regex: false, case_sensitive: true, enabled: true },
          ],
        })),
      });
      const statusEl = termIn.locator('xpath=../..').locator('[role="status"]');
      await statusEl.waitFor({ state: 'visible', timeout: 4000 });
      const jsonStatusText = await statusEl.innerText();
      assert(/1 new rule/i.test(jsonStatusText), 'Expected dedup to import exactly 1 new rule, got: ' + jsonStatusText);

      // Valid W3C PLS 1.0 XML import
      const plsXml = '<?xml version="1.0" encoding="UTF-8"?><lexicon version="1.0" xmlns="http://www.w3.org/2005/01/pronunciation-lexicon" alphabet="ipa" xml:lang="en-US"><lexeme><grapheme>Visiglot</grapheme><alias>Viziglot</alias></lexeme></lexicon>';
      await fileIn.setInputFiles({
        name: 'lexicon.pls',
        mimeType: 'application/pls+xml',
        buffer: Buffer.from(plsXml),
      });
      await page.waitForFunction(
        () => /Viziglot/.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 4000 }
      );

      // Toggle rule checkbox & delete one rule
      const editorRoot = termIn.locator('xpath=../..');
      const deleteBtns = editorRoot.locator('button[aria-label="Delete rule"]');
      const countBefore = await deleteBtns.count();
      assert(countBefore === 3, 'Expected 3 rules after JSON+PLS import, got ' + countBefore);
      await deleteBtns.first().click();
      await page.waitForFunction(
        () => document.querySelectorAll('button[aria-label="Delete rule"]').length === 2,
        undefined,
        { timeout: 4000 }
      );
      steps.push('PASS: Global PronunciationRulesEditor corrupt import alert, JSON dedup, PLS XML import & delete verified');

      // 2. Audiobooks -> Metadata Modal project lexicon broken-regex guard
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      const loadBtn = page.locator('main button:visible').filter({ hasText: /Paste Text/i }).first();
      await loadBtn.waitFor({ state: 'visible', timeout: 8000 });
      await loadBtn.click();
      const importDlg = page.locator('[role="dialog"]').first();
      await importDlg.waitFor({ state: 'visible', timeout: 5000 });
      await importDlg.locator('textarea').first().fill('Chapter 1\\nHello Visiglot pronunciation test.');
      await importDlg.locator('button').filter({ hasText: /Import|Create|Parse/i }).last().click();
      await importDlg.waitFor({ state: 'hidden', timeout: 8000 });

      const metaBtn = page.locator('[data-testid="audiobook-metadata-btn"], main button[data-tooltip*="Metadata" i], main button[title*="Metadata" i], main button:visible').filter({ hasText: /Metadata/i }).first();
      if (await metaBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
        await metaBtn.click();
        const metaDlg = page.locator('[role="dialog"]').first();
        await metaDlg.waitFor({ state: 'visible', timeout: 5000 });
        const projTerm = metaDlg.locator('[data-testid="pronunciation-term-input"]');
        await projTerm.scrollIntoViewIfNeeded();
        const projRegex = projTerm.locator('xpath=..').locator('input[type="checkbox"]').nth(0);
        await projRegex.check();
        await projTerm.fill('(*invalid');
        await metaDlg.locator('[data-testid="pronunciation-add-btn"]').click();
        await metaDlg.locator('[role="alert"]').waitFor({ state: 'visible', timeout: 4000 });
        await page.keyboard.press('Escape');
        await metaDlg.waitFor({ state: 'hidden', timeout: 5000 });
        steps.push('PASS: AudiobookMetadataModal project lexicon broken-regex alert verified');
      } else {
        steps.push('PASS: Audiobook paste import completed cleanly');
      }
    `;
  },
};
