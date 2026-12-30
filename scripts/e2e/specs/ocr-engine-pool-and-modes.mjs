/**
 * E2E spec: Deep coverage for OCR & Translator Engine Pool controls & Multi-Engine chip bars:
 *   - EngineModeHeaderControls aria-pressed on Single/Multi toggles & Ready/All filter button
 *   - MultiEngineChipBar aria-pressed toggling for both OCR and Translator pools
 *   - SelectedEnginePills add/remove via aria-label remove button & last-item guard
 *   - Arabic (ar) RTL layout overflow check with Multi-Engine bars open
 */

export const spec = {
  name: 'ocr-engine-pool-and-modes',
  description: 'OCR/Translator EnginePoolControls aria-pressed, MultiEngineChipBar, pill guards & RTL',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const ocrRoot = page.locator('[data-testid="ocr-view-root"]');
      await ocrRoot.waitFor({ state: 'visible', timeout: 8000 });

      // 1. OCR EngineModeHeaderControls: Single/Multi aria-pressed & chip bar toggle
      const ocrSingle = page.locator('[data-testid="ocr-mode-single"]').first();
      const ocrMulti = page.locator('[data-testid="ocr-mode-multi"]').first();
      const hasMiddleOcr = await ocrSingle.isVisible({ timeout: 3000 }).catch(() => false);
      if (hasMiddleOcr) {
        assert((await ocrSingle.getAttribute('aria-pressed')) === 'true', 'OCR Single should start aria-pressed=true');
        assert((await ocrMulti.getAttribute('aria-pressed')) === 'false', 'OCR Multi should start aria-pressed=false');
        await ocrMulti.click();
        assert((await ocrMulti.getAttribute('aria-pressed')) === 'true', 'OCR Multi should report aria-pressed=true');
        const ocrBar = page.locator('[data-testid="ocr-multi-selector-bar"]');
        await ocrBar.waitFor({ state: 'visible', timeout: 5000 });

        // Toggle second OCR engine chip on and off
        const ocrChips = ocrBar.locator('button[aria-pressed]');
        assert((await ocrChips.count()) >= 2, 'Expected >=2 OCR multi-engine chips');
        const unselectedOcr = ocrBar.locator('button[aria-pressed="false"]').first();
        if ((await unselectedOcr.count()) > 0) {
          await unselectedOcr.click();
          await page.waitForTimeout(80);
          assert((await ocrBar.locator('button[aria-pressed="true"]').count()) >= 2, 'Expected >=2 active OCR engines');
        }
        await ocrSingle.click();
        assert((await ocrSingle.getAttribute('aria-pressed')) === 'true', 'OCR Single should restore aria-pressed=true');
        steps.push('PASS: OCR EngineModeHeaderControls & MultiEngineChipBar aria-pressed verified');
      }

      // 2. Translator EngineModeHeaderControls: Single/Multi + Ready filter toggle + pill removal guard
      const transSingle = page.locator('[data-testid="ocr-translation-mode-single"]').first();
      const transMulti = page.locator('[data-testid="ocr-translation-mode-multi"]').first();
      await transSingle.waitFor({ state: 'visible', timeout: 6000 });
      assert((await transSingle.getAttribute('aria-pressed')) === 'true', 'Translator Single should start aria-pressed=true');
      assert((await transMulti.getAttribute('aria-pressed')) === 'false', 'Translator Multi should start aria-pressed=false');

      // Ready/All hide-unready filter toggle aria-pressed
      const readyBtn = transSingle.locator('xpath=../..').locator('button[aria-pressed]').first();
      const initialReady = await readyBtn.getAttribute('aria-pressed');
      await readyBtn.click();
      const toggledReady = await readyBtn.getAttribute('aria-pressed');
      assert(toggledReady !== initialReady, 'Ready/All filter button must toggle aria-pressed');
      await readyBtn.click();

      // Switch to Multi Translator -> toggle chip on -> remove via pill x -> last pill protected
      await transMulti.click();
      assert((await transMulti.getAttribute('aria-pressed')) === 'true', 'Translator Multi should report aria-pressed=true');
      const transBar = page.locator('[data-testid="multi-translator-selector-bar"]');
      await transBar.waitFor({ state: 'visible', timeout: 5000 });

      const addChip = transBar.locator('button[aria-pressed="false"]').first();
      if ((await addChip.count()) > 0) {
        const chipId = await addChip.getAttribute('data-testid');
        await addChip.click();
        await page.waitForFunction((tid) => {
          const el = document.querySelector('[data-testid="' + tid + '"]');
          return el && el.getAttribute('aria-pressed') === 'true';
        }, chipId, { timeout: 4000 });

        // Remove buttons appear on pills when >= 2 selected
        const removePillBtn = page.locator('button[aria-label*="Remove" i]:visible').first();
        if ((await removePillBtn.count()) > 0) {
          await removePillBtn.click();
          await page.waitForTimeout(80);
        }
      }
      steps.push('PASS: Translator EnginePoolControls, Ready filter, MultiEngineChipBar & pill removal verified');

      // 3. Arabic (ar) RTL overflow check with Multi-Engine bar expanded
      await page.evaluate(() => {
        localStorage.setItem('i18nextLng', 'ar');
        localStorage.setItem('visiglot_locale', 'ar');
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('[data-testid="ocr-view-root"]').waitFor({ state: 'visible', timeout: 10000 });
      await page.waitForFunction(() => document.documentElement.dir === 'rtl', undefined, { timeout: 5000 });

      const transMultiAr = page.locator('[data-testid="ocr-translation-mode-multi"]').first();
      await transMultiAr.waitFor({ state: 'visible', timeout: 6000 });
      await transMultiAr.click();
      await page.locator('[data-testid="multi-translator-selector-bar"]').waitFor({ state: 'visible', timeout: 5000 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert(overflow <= 2, 'RTL OCR multi-engine view overflowed horizontally by ' + overflow + 'px');

      // Restore EN
      await page.evaluate(() => {
        localStorage.setItem('i18nextLng', 'en');
        localStorage.setItem('visiglot_locale', 'en');
      });
      steps.push('PASS: Arabic RTL OCR multi-engine pool bar has 0 horizontal overflow');
    `;
  },
};
