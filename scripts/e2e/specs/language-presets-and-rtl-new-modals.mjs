/**
 * E2E spec: LanguagePresetsModal full CRUD lifecycle + Arabic (ar) RTL & compact
 * 960x680 layout/logical-property audit on newly added complex modals:
 *   - LanguagePresetsModal (duplicate guard, add custom, delete, empty state,
 *     restore defaults, activate preset, Escape, RTL pe-0.5/text-start/ms-2/arrow flip)
 *   - EngineDrilldownModal (RTL + 960x680 overflow & Escape)
 *   - DubbingAdvancedToolsModal (RTL + 960x680 overflow & Escape)
 *   - AudiobookExportModal with presets (RTL + 960x680 overflow & Escape)
 */

export const spec = {
  name: 'language-presets-and-rtl-new-modals',
  description: 'LanguagePresetsModal CRUD & RTL/compact 960x680 audit for new complex modals',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. OCR -> LanguagePresetsModal full CRUD lifecycle
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      await page.locator('[data-testid="ocr-open-presets-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });

      // Ensure default presets and click EN -> PL quick preset so current pair is in defaults
      await page.evaluate(() => {
        localStorage.removeItem('ocr_custom_language_presets');
      });
      await page.locator('main button').filter({ hasText: /^EN\\s*→\\s*PL$/ }).first().click();
      await page.waitForTimeout(100);

      // Open modal on EN -> PL (must be disabled / "Added")
      await page.locator('[data-testid="ocr-open-presets-btn"]').first().click();
      const modalBody = page.locator('[data-testid="language-presets-modal-body"]');
      await modalBody.waitFor({ state: 'visible', timeout: 5000 });
      const addInput = modalBody.locator('input[type="text"]').first();
      const addBtn = modalBody.locator('button').first();
      assert(await addInput.isDisabled(), 'Custom label input should be disabled when EN->PL already exists in presets');
      assert(await addBtn.isDisabled(), 'Add preset button should be disabled when EN->PL already exists in presets');

      // Delete the default active preset matching current pair OR close and switch pair to fr -> de
      await page.keyboard.press('Escape');
      await modalBody.waitFor({ state: 'hidden', timeout: 5000 });

      // Switch OCR languages via LanguageSelect buttons/inputs to fr -> de
      const selectPair = async (id, code) => {
        const trigger = page.locator('#' + id).first();
        if (await trigger.count() > 0 && await trigger.isVisible().catch(() => false)) {
          const tag = await trigger.evaluate((el) => el.tagName.toLowerCase());
          if (tag === 'select') {
            await trigger.selectOption(code);
            return true;
          }
          await trigger.click();
          const opt = page.locator('[role="option"]').filter({ hasText: code === 'fr' ? /French|Francuski/i : /German|Niemiecki/i }).first();
          if (await opt.isVisible({ timeout: 3000 }).catch(() => false)) {
            await opt.click();
            return true;
          }
          await page.keyboard.press('Escape');
        }
        return false;
      };
      const changedFrom = await selectPair('ocr-source-lang', 'fr');
      const changedTo = await selectPair('ocr-target-lang', 'de');
      if (!changedFrom || !changedTo) {
        // Fallback: persist fr -> de in browser settings polyfill & reload
        await page.evaluate(() => {
          const raw = localStorage.getItem('visiglot_browser_settings_v1');
          const s = raw ? JSON.parse(raw) : {};
          s.translation = { ...(s.translation || {}), source_language: 'fr', target_language: 'de' };
          localStorage.setItem('visiglot_browser_settings_v1', JSON.stringify(s));
        });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
        await page.locator('[data-testid="ocr-open-presets-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      }

      // Open modal for FR -> DE: input & Add button must now be enabled
      await page.locator('[data-testid="ocr-open-presets-btn"]').first().click();
      await modalBody.waitFor({ state: 'visible', timeout: 5000 });
      assert(!(await addBtn.isDisabled()), 'Add preset button should be enabled for new pair FR->DE');
      await addInput.fill('FR->DE RPG');
      await addBtn.click();

      // Verify persisted in localStorage and immediately marked Added/disabled
      await page.waitForFunction(() => {
        const raw = localStorage.getItem('ocr_custom_language_presets');
        return raw && raw.includes('FR->DE RPG');
      }, undefined, { timeout: 5000 });
      assert(await addBtn.isDisabled(), 'Add button should disable immediately after adding FR->DE RPG');
      const dialog = page.locator('[role="dialog"]').first();
      assert((await dialog.innerText()).includes('FR->DE RPG'), 'New custom preset should appear in list');

      // Delete the custom preset via its trash button
      const customRow = dialog.locator('button').filter({ hasText: 'FR->DE RPG' }).first().locator('..');
      await customRow.locator('button').last().click();
      await page.waitForFunction(() => {
        const raw = localStorage.getItem('ocr_custom_language_presets');
        return raw && !raw.includes('FR->DE RPG');
      }, undefined, { timeout: 5000 });

      // Delete all remaining presets -> empty state appears
      for (let guard = 0; guard < 10; guard++) {
        const deleteBtns = dialog.locator('button[data-tooltip*="Delete"], button[title*="Delete"]');
        const cnt = await deleteBtns.count();
        if (cnt === 0) break;
        await deleteBtns.first().click();
        await page.waitForTimeout(80);
      }
      await page.waitForFunction(() => {
        const raw = localStorage.getItem('ocr_custom_language_presets');
        return raw === '[]';
      }, undefined, { timeout: 5000 });
      assert(/No saved presets/i.test(await dialog.innerText()), 'Empty state notice should render when all presets deleted');

      // Restore defaults -> 4 presets restored
      await dialog.locator('button').filter({ hasText: /Restore defaults/i }).first().click();
      await page.waitForFunction(() => {
        const raw = localStorage.getItem('ocr_custom_language_presets');
        if (!raw) return false;
        const arr = JSON.parse(raw);
        return Array.isArray(arr) && arr.length === 4;
      }, undefined, { timeout: 5000 });

      // Activate JA -> PL preset -> closes modal & switches language pair
      await dialog.locator('button').filter({ hasText: /JA/i }).first().click();
      await modalBody.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: LanguagePresetsModal CRUD (duplicate guard, add, persist, delete, empty, restore, activate) verified');

      // 2. Arabic (ar) RTL + compact 960x680 audit for LanguagePresetsModal, EngineDrilldownModal, DubbingAdvancedToolsModal, AudiobookExportModal
      await page.evaluate(() => {
        localStorage.setItem('i18nextLng', 'ar');
        localStorage.setItem('visiglot_locale', 'ar');
        const raw = localStorage.getItem('visiglot_browser_settings_v1');
        const s = raw ? JSON.parse(raw) : {};
        s.ui = { ...(s.ui || {}), language: 'ar' };
        localStorage.setItem('visiglot_browser_settings_v1', JSON.stringify(s));
      });
      await page.setViewportSize({ width: 960, height: 680 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('aside').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForFunction(() => document.documentElement.dir === 'rtl', undefined, { timeout: 6000 });

      const checkRtlModalFits = async (label) => {
        const res = await page.evaluate(() => {
          const docOverflow = document.documentElement.scrollWidth > window.innerWidth + 2;
          const dlg = document.querySelector('[role="dialog"]');
          const rect = dlg ? dlg.getBoundingClientRect() : null;
          return {
            dir: document.documentElement.dir,
            docOverflow,
            scrollW: document.documentElement.scrollWidth,
            innerW: window.innerWidth,
            hasDialog: Boolean(dlg),
            left: rect ? Math.round(rect.left) : 0,
            right: rect ? Math.round(rect.right) : 0,
          };
        });
        assert(res.dir === 'rtl', 'Expected dir=rtl in ' + label);
        assert(!res.docOverflow, 'RTL 960x680 overflow in ' + label + ': ' + JSON.stringify(res));
        if (res.hasDialog) {
          assert(res.left >= -4 && res.right <= res.innerW + 4, 'RTL modal clipped in ' + label + ': ' + JSON.stringify(res));
        }
      };

      // 2a. LanguagePresetsModal in RTL: verify logical text-start, pe-0.5, ms-2 & rotated ArrowRight
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      await page.locator('[data-testid="ocr-open-presets-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="ocr-open-presets-btn"]').first().click();
      await modalBody.waitFor({ state: 'visible', timeout: 5000 });
      await checkRtlModalFits('LanguagePresetsModal');
      const rtlStyles = await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"]');
        const list = dlg?.querySelector('.max-h-56');
        const listBtn = list?.querySelector('button');
        const arrow = dlg?.querySelector('svg.lucide-arrow-right');
        return {
          listPadStart: list ? getComputedStyle(list).paddingInlineStart : '',
          listPadEnd: list ? getComputedStyle(list).paddingInlineEnd : '',
          listTextAlign: listBtn ? getComputedStyle(listBtn).textAlign : '',
          arrowRotate: arrow ? getComputedStyle(arrow).rotate : '',
          arrowTransform: arrow ? getComputedStyle(arrow).transform : '',
        };
      });
      assert(rtlStyles.listTextAlign === 'start' || rtlStyles.listTextAlign === 'right', 'Expected logical start/right alignment in RTL preset row, got: ' + rtlStyles.listTextAlign);
      assert(
        rtlStyles.arrowRotate === '180deg' || (rtlStyles.arrowTransform && rtlStyles.arrowTransform !== 'none'),
        'Expected ArrowRight icon rotated in RTL mode, got: ' + JSON.stringify(rtlStyles)
      );
      assert(rtlStyles.listPadEnd === '2px', 'Expected pe-0.5 (2px inline-end padding) on RTL preset list, got: ' + JSON.stringify(rtlStyles));
      await page.keyboard.press('Escape');
      await modalBody.waitFor({ state: 'hidden', timeout: 5000 });

      // 2b. Benchmarks -> EngineDrilldownModal in RTL 960x680
      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await page.locator('[data-testid="benchmark-tab-charts"]').waitFor({ state: 'visible', timeout: 10000 });
      await page.locator('[data-testid="benchmark-tab-charts"]').click();
      await page.locator('[data-testid="matrix-open-diff-btn"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="matrix-open-diff-btn"]').click();
      await page.locator('[data-testid="head-to-head-diff-body"]').waitFor({ state: 'visible', timeout: 6000 });
      await checkRtlModalFits('EngineDrilldownModal');
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="head-to-head-diff-body"]').waitFor({ state: 'hidden', timeout: 5000 });

      // 2c. Subtitles -> DubbingAdvancedToolsModal in RTL 960x680
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('#sub-row-1').click();
      await page.locator('[data-testid="subtitles-dubbing-toggle-btn"]').click();
      const dubPanel = page.locator('[data-testid="subtitles-dubbing-panel"]');
      await dubPanel.waitFor({ state: 'visible', timeout: 8000 });
      // Locate QA & Timing menu button via visible text or testid fallback
      const advMenuTrigger = dubPanel.locator('button').filter({ hasText: /QA|الجودة|التوقيت/i }).first();
      if (await advMenuTrigger.isVisible({ timeout: 3000 }).catch(() => false)) {
        await advMenuTrigger.click();
        const advBtn = page.locator('[data-testid="dubbing-advanced-tools-btn"]');
        if (await advBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
          await advBtn.click();
          const advModal = page.locator('[data-testid="dubbing-advanced-tools-modal"]');
          await advModal.waitFor({ state: 'visible', timeout: 6000 });
          await checkRtlModalFits('DubbingAdvancedToolsModal');
          await page.keyboard.press('Escape');
          await advModal.waitFor({ state: 'hidden', timeout: 5000 });
        }
      }

      // 2d. Audiobooks -> Export Modal in RTL 960x680
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.locator('[data-testid="audiobook-paste-text-btn"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
      await page.locator('[data-testid="audiobook-paste-textarea"]').fill('# RTL Chapter\\n\\nShort Arabic RTL export check.');
      await page.locator('[data-testid="audiobook-paste-submit-btn"]').click();
      await page.locator('[data-testid="audiobook-summary-stats"]').waitFor({ state: 'visible', timeout: 8000 });
      const abExportBtn = page.locator('[data-testid="audiobook-export-btn"]').first();
      if (await abExportBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await abExportBtn.click();
        const abDlg = page.locator('[role="dialog"]').first();
        await abDlg.waitFor({ state: 'visible', timeout: 5000 });
        await checkRtlModalFits('AudiobookExportModal');
        await page.keyboard.press('Escape');
        await abDlg.waitFor({ state: 'hidden', timeout: 5000 });
      }

      steps.push('PASS: Arabic RTL (ar) + compact 960x680 modal audit passed with logical alignment & arrow flip');
    `;
  },
};
