/**
 * E2E spec: Deep coverage for DualSubSettingsDialog styling/auto-.ass extension,
 * ManualInputDialog toolbar (Insert original, Strip numbering, Undo/Redo, Submit),
 * and TranslationMemoryManagerSection full CRUD + corrupt-import error guard.
 */

export const spec = {
  name: 'subtitles-dual-export-manual-and-tm-crud',
  description: 'DualSub auto-.ass/styling, ManualInput toolbar/submit & TM CRUD/corrupt-import guard',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. Subtitles -> DualSubSettingsDialog auto-.ass extension & styling controls
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('#sub-row-4').waitFor({ state: 'visible', timeout: 5000 });

      const exportBtn = page.locator('main button:visible').filter({ hasText: /Export Subtitles/i }).first();
      await exportBtn.click();
      const exportDlg = page.locator('[role="dialog"]').first();
      await exportDlg.waitFor({ state: 'visible', timeout: 5000 });

      const pathInput = exportDlg.locator('input[type="text"]').first();
      await pathInput.fill('C:\\\\Temp\\\\sample_movie.srt');
      const dualChk = exportDlg.locator('input[type="checkbox"]').nth(1);
      if (!(await dualChk.isChecked())) {
        await dualChk.click();
      }
      await page.waitForFunction(() => {
        const inp = document.querySelector('[role="dialog"] input[type="text"]');
        return inp && inp.value.endsWith('.ass');
      }, undefined, { timeout: 4000 });
      assert((await pathInput.inputValue()).endsWith('.ass'), 'Enabling Dual-Subs must rewrite .srt extension to .ass');

      // DualSubStylingFields controls (position select + 3 range sliders) should mount when mergeDual is true
      const posSel = exportDlg.locator('select').first();
      await posSel.selectOption('bottom');
      assert((await posSel.inputValue()) === 'bottom', 'DualSub position select should switch to bottom');
      const dlgRanges = exportDlg.locator('input[type="range"]');
      assert((await dlgRanges.count()) === 3, 'Expected 3 DualSub range sliders (scale, alpha, lineCharLimit), got ' + (await dlgRanges.count()));
      await dlgRanges.nth(0).fill('75');
      await dlgRanges.nth(1).fill('30');
      await dlgRanges.nth(2).fill('55');
      const styledText = await exportDlg.innerText();
      assert(styledText.includes('75%') && styledText.includes('30%') && styledText.includes('55'), 'DualSub styling badges should reflect slider values');
      await page.keyboard.press('Escape');
      await exportDlg.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: DualSubSettingsDialog auto-.ass extension & styling controls verified');

      // 2. ManualInputDialog: Insert original, Undo/Redo, Strip numbering, Approve & continue
      await page.locator('#sub-row-1').click();
      await page.keyboard.down('Shift');
      await page.locator('#sub-row-4').click();
      await page.keyboard.up('Shift');
      await page.locator('#sub-row-2').click({ button: 'right' });
      await page.locator('button:visible').filter({ hasText: /Manual/i }).first().click();

      const ta = page.locator('main textarea:visible').first();
      await ta.waitFor({ state: 'visible', timeout: 8000 });

      // Insert numbered lines -> Strip numbers -> exact match
      const nl = String.fromCharCode(10);
      await ta.fill('1. Pierwsza linia PL' + nl + '2. Druga linia PL' + nl + '3. Trzecia linia PL' + nl + '4. Czwarta linia PL');
      await page.locator('main button:visible').filter({ hasText: /Strip numbers/i }).first().click();
      await page.waitForFunction(() => {
        const el = Array.from(document.querySelectorAll('main textarea')).find((t) => t.offsetParent !== null);
        return el && el.value.includes('Pierwsza linia PL') && !/^1\\./m.test(el.value);
      }, undefined, { timeout: 5000 }).catch((e) => { throw new Error('wait-strip-numbers: ' + e.message); });

      // Insert original -> Undo restores Polish lines -> Redo brings original back -> Undo restores Polish
      const beforeInsert = await ta.inputValue();
      await page.locator('main button:visible').filter({ hasText: /Insert original/i }).first().click();
      await page.waitForFunction((prev) => {
        const el = Array.from(document.querySelectorAll('main textarea')).find((t) => t.offsetParent !== null);
        return el && el.value !== prev;
      }, beforeInsert, { timeout: 5000 }).catch((e) => { throw new Error('wait-insert-orig: ' + e.message); });

      await page.locator('main button:visible').filter({ hasText: /^Undo$/i }).first().click();
      await page.waitForFunction(() => {
        const el = Array.from(document.querySelectorAll('main textarea')).find((t) => t.offsetParent !== null);
        return el && el.value.includes('Pierwsza linia PL');
      }, undefined, { timeout: 5000 }).catch((e) => { throw new Error('wait-undo-1: ' + e.message); });

      await page.locator('main button:visible').filter({ hasText: /^Redo$/i }).first().click();
      await page.waitForFunction((prev) => {
        const el = Array.from(document.querySelectorAll('main textarea')).find((t) => t.offsetParent !== null);
        return el && el.value !== prev;
      }, beforeInsert, { timeout: 5000 }).catch((e) => { throw new Error('wait-redo: ' + e.message); });

      await page.locator('main button:visible').filter({ hasText: /^Undo$/i }).first().click();
      await page.waitForFunction(() => {
        const el = Array.from(document.querySelectorAll('main textarea')).find((t) => t.offsetParent !== null);
        return el && el.value.includes('Pierwsza linia PL');
      }, undefined, { timeout: 5000 }).catch((e) => { throw new Error('wait-undo-2: ' + e.message); });

      // Submit matching 4 lines -> verify rows updated in subtitle table
      const submitBtn = page.locator('main button:visible').filter({ hasText: /Submit & Continue/i }).first();
      assert(!(await submitBtn.isDisabled()), 'Submit & Continue should be enabled when 4/4 lines match');
      await submitBtn.click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 6000 });
      await page.waitForFunction(
        () => (document.querySelector('#sub-row-1')?.innerText || '').includes('Pierwsza linia PL'),
        undefined,
        { timeout: 5000 }
      ).catch((e) => { throw new Error('wait-sub-row-1: ' + e.message); });
      steps.push('PASS: ManualInputDialog Strip numbering, Insert original, Undo/Redo & Submit verified');

      // 3. Settings -> Translation Memory manager: corrupt import guard, valid JSON import,
      //    search filter, inline edit, delete & Clear-All cancel/confirm
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      const quickSearch = page.locator('[data-testid="settings-quick-search-input"]').first();
      await quickSearch.waitFor({ state: 'visible', timeout: 8000 });
      await quickSearch.fill('translation memory');
      await page.locator('[data-testid="settings-quick-search-results"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-quick-search-results"] button').first().click();

      const tmSec = page.locator('[data-testid="tm-manager-section"]');
      await tmSec.waitFor({ state: 'visible', timeout: 8000 });
      await tmSec.scrollIntoViewIfNeeded();

      const tmInput = page.locator('[data-testid="tm-import-input"]');
      // 3a. Corrupt JSON -> error feedback banner, app stays intact
      await tmInput.setInputFiles({
        name: 'broken_tm.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{bad-json', 'utf8'),
      });
      await page.waitForFunction(
        () => Boolean(document.querySelector('[data-testid="tm-manager-section"] .text-rose-300')),
        undefined,
        { timeout: 5000 }
      ).catch((e) => { throw new Error('wait-tm-corrupt-err: ' + e.message); });

      // 3b. Valid JSON array import with 2 entries matching TranslationMemoryEntry schema
      const validTm = JSON.stringify([
        {
          key: 'e2e_tm_1',
          contextKey: 'en->pl|GoogleFree|',
          sourceText: 'Dragon Blade',
          normalizedSource: 'dragon blade',
          translatedText: 'Smocze Ostrze',
          sourceLang: 'en',
          targetLang: 'pl',
          provider: 'GoogleFree',
          hits: 3,
          updatedAt: Date.now(),
        },
        {
          key: 'e2e_tm_2',
          contextKey: 'en->pl|DeepL|',
          sourceText: 'Iron Shield',
          normalizedSource: 'iron shield',
          translatedText: 'Żelazna Tarcza',
          sourceLang: 'en',
          targetLang: 'pl',
          provider: 'DeepL',
          hits: 1,
          updatedAt: Date.now(),
        },
      ]);
      await tmInput.setInputFiles({
        name: 'valid_tm.json',
        mimeType: 'application/json',
        buffer: Buffer.from(validTm, 'utf8'),
      });
      await page.waitForFunction(
        () => {
          const txt = document.querySelector('[data-testid="tm-manager-section"]')?.innerText || '';
          return txt.includes('Dragon Blade') && txt.includes('Iron Shield');
        },
        undefined,
        { timeout: 5000 }
      ).catch((e) => { throw new Error('wait-tm-import: ' + e.message); });

      // 3c. Search filter narrows results, Clear restores
      const tmSearch = page.locator('[data-testid="tm-search-input"]');
      await tmSearch.fill('Iron');
      await page.waitForFunction(
        () => {
          const txt = document.querySelector('[data-testid="tm-manager-section"]')?.innerText || '';
          return txt.includes('Iron Shield') && !txt.includes('Dragon Blade');
        },
        undefined,
        { timeout: 5000 }
      ).catch((e) => { throw new Error('wait-tm-search-filter: ' + e.message); });
      await tmSec.locator('button[aria-label="Clear"]').first().click();
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="tm-manager-section"]')?.innerText || '').includes('Dragon Blade'),
        undefined,
        { timeout: 5000 }
      ).catch((e) => { throw new Error('wait-tm-search-clear: ' + e.message); });

      // 3d. Inline Edit Dragon Blade -> Ostrze Smoka (Enter saves)
      const editBtn = tmSec.locator('button[data-tooltip="Edit"], button[title="Edit"]').first();
      await editBtn.click();
      const editInput = tmSec.locator('input[type="text"]').last();
      await editInput.fill('Ostrze Smoka');
      await editInput.press('Enter');
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="tm-manager-section"]')?.innerText || '').includes('Ostrze Smoka'),
        undefined,
        { timeout: 5000 }
      ).catch((e) => { throw new Error('wait-tm-edit: ' + e.message); });

      // 3e. Delete single entry, then Clear All cancel -> confirm
      await tmSec.locator('button[data-tooltip="Delete"], button[title="Delete"]').first().click();
      await page.waitForFunction(
        () => !(document.querySelector('[data-testid="tm-manager-section"]')?.innerText || '').includes('Ostrze Smoka'),
        undefined,
        { timeout: 5000 }
      ).catch((e) => { throw new Error('wait-tm-delete: ' + e.message); });
      const clearBtn = tmSec.locator('button').filter({ hasText: /Clear TM/i }).first();
      await clearBtn.click();
      await tmSec.locator('button').filter({ hasText: /^Cancel$/i }).first().click();
      assert((await tmSec.innerText()).includes('Iron Shield'), 'Canceling Clear TM must preserve remaining TM entry');
      await clearBtn.click();
      await tmSec.locator('button').filter({ hasText: /^Confirm$/i }).first().click();
      await page.waitForFunction(
        () => !(document.querySelector('[data-testid="tm-manager-section"]')?.innerText || '').includes('Iron Shield'),
        undefined,
        { timeout: 5000 }
      ).catch((e) => { throw new Error('wait-tm-clear-all: ' + e.message); });
      steps.push('PASS: Translation Memory corrupt-import guard, JSON import, search, inline edit, delete & Clear-All verified');
    `;
  },
};
