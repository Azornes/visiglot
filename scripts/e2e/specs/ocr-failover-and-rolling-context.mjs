/**
 * E2E spec: OCR Session Controls (Rolling Context toggle/clear, Failover Chain
 * popover/chip ordering/Escape dismissal), Translation Memory clear button,
 * Game Profile process matching, auto-switch toggle & multi-ROI slot CRUD +
 * reload persistence.
 */

export const spec = {
  name: 'ocr-failover-and-rolling-context',
  description: 'OCR rolling context, failover chain Escape/order, TM clear & ROI slot CRUD',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // Seed OCR bounds so multi-ROI slot creation is available in GameProfilesBar
      await page.evaluate(() => {
        const raw = localStorage.getItem('visiglot_browser_settings_v1');
        const settings = raw ? JSON.parse(raw) : {};
        settings.ocr = {
          ...(settings.ocr || {}),
          last_ocr_x: 100,
          last_ocr_y: 200,
          last_ocr_x2: 520,
          last_ocr_y2: 340,
        };
        localStorage.setItem('visiglot_browser_settings_v1', JSON.stringify(settings));
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle').catch(() => {});

      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      const sessionBar = page.locator('[data-testid="ocr-session-controls-bar"]');
      await sessionBar.waitFor({ state: 'visible', timeout: 8000 });
      const seededBoundsOk = await page.evaluate(() => {
        try {
          const s = JSON.parse(localStorage.getItem('visiglot_browser_settings_v1') || '{}');
          return Number(s?.ocr?.last_ocr_x2) > Number(s?.ocr?.last_ocr_x);
        } catch {
          return false;
        }
      });
      assert(seededBoundsOk, 'Seeded OCR bounds should persist in localStorage after reload');

      // 1. Rolling Dialogue Context toggle
      const rollingToggle = page.locator('[data-testid="ocr-rolling-context-toggle"]');
      const initialRolling = await rollingToggle.getAttribute('aria-pressed');
      await rollingToggle.click();
      const toggledRolling = await rollingToggle.getAttribute('aria-pressed');
      assert(toggledRolling !== initialRolling, 'Rolling context aria-pressed should toggle');
      if (toggledRolling !== 'true') {
        await rollingToggle.click();
      }
      assert((await rollingToggle.getAttribute('aria-pressed')) === 'true', 'Rolling context should be enabled');
      steps.push('PASS: Rolling context toggle verified');

      // 2. Failover Chain popover: open, toggle chip ordering, verify summary, Escape close
      const failoverToggle = page.locator('[data-testid="ocr-failover-toggle"]');
      await failoverToggle.click();
      const failoverEditor = page.locator('[data-testid="ocr-failover-editor"]');
      await failoverEditor.waitFor({ state: 'visible', timeout: 5000 });
      assert((await failoverToggle.getAttribute('aria-expanded')) === 'true', 'Failover toggle should expand');
      assert((await failoverEditor.getAttribute('role')) === 'dialog', 'Failover editor should have role=dialog');

      const chips = failoverEditor.locator('button[data-testid^="ocr-failover-chip-"]');
      const chipCount = await chips.count();
      assert(chipCount >= 2, 'Expected >= 2 failover candidate chips, got ' + chipCount);

      const firstChip = chips.first();
      const wasPressed = await firstChip.getAttribute('aria-pressed');
      await firstChip.click();
      const nowPressed = await firstChip.getAttribute('aria-pressed');
      assert(nowPressed !== wasPressed, 'Failover chip aria-pressed should toggle');
      if (nowPressed === 'true') {
        const chipLabel = (await firstChip.innerText()).trim();
        assert(chipLabel.startsWith('1.') || chipLabel.startsWith('2.') || chipLabel.startsWith('3.'), 'Selected failover chip should display numeric order, got: ' + chipLabel);
      }

      // Close failover popover with Escape
      await page.keyboard.press('Escape');
      await failoverEditor.waitFor({ state: 'hidden', timeout: 5000 });
      assert((await failoverToggle.getAttribute('aria-expanded')) === 'false', 'Escape should close failover editor');
      steps.push('PASS: Failover chain popover, chip ordering & Escape verified');

      // 3. Switch to Text Input mode, translate to populate TM & rolling context, then clear both
      const textModeTab = page.locator('main button:visible').filter({ hasText: /^Text$/i }).first();
      if (await textModeTab.isVisible().catch(() => false)) {
        await textModeTab.click();
      }
      const sourceTextarea = page.locator('main textarea:visible').first();
      if (await sourceTextarea.isVisible().catch(() => false)) {
        await sourceTextarea.fill('The hero opens the ancient shrine door.');
        const translateBtn = page.locator('main button:visible').filter({ hasText: /^Translate$/i }).first();
        if (await translateBtn.isVisible().catch(() => false)) {
          await translateBtn.click();
          await page.waitForTimeout(450);
        }
      }
      const rollingClear = page.locator('[data-testid="ocr-rolling-context-clear"]');
      if (await rollingClear.isVisible().catch(() => false)) {
        await rollingClear.click();
        await rollingClear.waitFor({ state: 'hidden', timeout: 5000 });
        steps.push('PASS: Rolling context clear button emptied history');
      }
      const tmClear = page.locator('[data-testid="ocr-tm-clear-btn"]');
      if (await tmClear.isVisible().catch(() => false)) {
        await tmClear.click();
        await tmClear.waitFor({ state: 'hidden', timeout: 5000 });
        steps.push('PASS: OCR Translation Memory clear button emptied TM cache');
      }

      // 4. GameProfilesBar: Auto-switch toggle, save custom profile with process match, add ROI slot & reload persistence
      const autoSwitchBtn = page.locator('[data-testid="game-profile-autoswitch-toggle"]');
      await autoSwitchBtn.waitFor({ state: 'visible', timeout: 5000 });
      const initAuto = await autoSwitchBtn.getAttribute('aria-pressed');
      await autoSwitchBtn.click();
      assert((await autoSwitchBtn.getAttribute('aria-pressed')) !== initAuto, 'Auto-switch toggle should flip aria-pressed');

      await page.locator('[data-testid="game-profile-save-btn"]').click();
      const nameInput = page.locator('[data-testid="game-profile-name-input"]');
      await nameInput.waitFor({ state: 'visible', timeout: 5000 });
      await nameInput.fill('E2E Witcher Profile');
      await page.locator('[data-testid="game-profile-process-input"]').fill('witcher3.exe');
      await page.locator('[data-testid="game-profile-confirm-save-btn"]').click();
      await nameInput.waitFor({ state: 'hidden', timeout: 5000 });

      // Multi-ROI slot popover should appear because OCR bounds are non-empty
      // Regression guard: ensure the profile <select> never bleeds over sibling buttons
      const roiTrigger = page.locator('[data-testid="game-profile-roi-slots-trigger"]');
      await roiTrigger.waitFor({ state: 'visible', timeout: 5000 });
      const overlapCheck = await page.evaluate(() => {
        const sel = document.querySelector('[data-testid="game-profile-selector"]')?.getBoundingClientRect();
        const auto = document.querySelector('[data-testid="game-profile-autoswitch-toggle"]')?.getBoundingClientRect();
        const roi = document.querySelector('[data-testid="game-profile-roi-slots-trigger"]')?.getBoundingClientRect();
        if (!sel || !auto || !roi) return { ok: false, reason: 'missing rects' };
        return {
          ok: sel.right <= auto.left + 1 && auto.right <= roi.left + 1,
          selRight: Math.round(sel.right),
          autoLeft: Math.round(auto.left),
          roiLeft: Math.round(roi.left),
        };
      });
      assert(overlapCheck.ok, 'GameProfilesBar select overlaps sibling buttons: ' + JSON.stringify(overlapCheck));
      await roiTrigger.click();
      const roiDialog = page.locator('[data-testid="game-profile-roi-slots"]');
      await roiDialog.waitFor({ state: 'visible', timeout: 5000 });
      assert((await roiDialog.getAttribute('role')) === 'dialog', 'ROI slots popover should have role=dialog');

      await page.locator('[data-testid="roi-slot-add-btn"]').click();
      const roiNameInput = page.locator('[data-testid="roi-slot-name-input"]');
      await roiNameInput.waitFor({ state: 'visible', timeout: 5000 });
      await roiNameInput.fill('Dialog Box');
      await page.locator('[data-testid="roi-slot-confirm-btn"]').click();
      const slotBtn1 = page.locator('[data-testid="roi-slot-btn-1"]');
      await slotBtn1.waitFor({ state: 'visible', timeout: 5000 });
      const slot1Text = await slotBtn1.innerText();
      assert(slot1Text.includes('ROI 1') && slot1Text.includes('Alt+1'), 'Expected initial auto-captured ROI slot Alt+1 ROI 1, got: ' + slot1Text);

      const slotBtn2 = page.locator('[data-testid="roi-slot-btn-2"]');
      await slotBtn2.waitFor({ state: 'visible', timeout: 5000 });
      const slot2Text = await slotBtn2.innerText();
      assert(slot2Text.includes('Dialog Box') && slot2Text.includes('Alt+2'), 'Expected added ROI slot Alt+2 Dialog Box, got: ' + slot2Text);

      // Escape closes ROI popover
      await page.keyboard.press('Escape');
      await roiDialog.waitFor({ state: 'hidden', timeout: 5000 });

      // Reload & verify custom profile + ROI slots persisted
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('[data-testid="game-profile-selector"]').waitFor({ state: 'visible', timeout: 8000 });
      const selector = page.locator('[data-testid="game-profile-selector"]');
      const matchedOpt = await selector.evaluate((el) => {
        const opts = Array.from(el.querySelectorAll('option'));
        const found = opts.find((o) => (o.textContent || '').includes('E2E Witcher Profile'));
        return found ? found.value : '';
      });
      assert(Boolean(matchedOpt), 'Saved custom game profile should persist across reload');
      await selector.selectOption(matchedOpt);
      await roiTrigger.waitFor({ state: 'visible', timeout: 5000 });
      await roiTrigger.click();
      await page.locator('[data-testid="roi-slot-btn-2"]').waitFor({ state: 'visible', timeout: 5000 });
      const reloadedSlot2 = await page.locator('[data-testid="roi-slot-btn-2"]').innerText();
      assert(reloadedSlot2.includes('Dialog Box'), 'Expected reloaded ROI slot #2 Dialog Box, got: ' + reloadedSlot2);
      await page.keyboard.press('Escape');

      // Delete custom profile cleanly
      const delBtn = page.locator('[data-testid="game-profile-delete-btn"]');
      await delBtn.waitFor({ state: 'visible', timeout: 5000 });
      await delBtn.click();
      const stillExists = await selector.evaluate((el) =>
        Array.from(el.querySelectorAll('option')).some((o) => (o.textContent || '').includes('E2E Witcher Profile'))
      );
      assert(!stillExists, 'Deleted custom game profile should be removed from selector');
      steps.push('PASS: Game profile process match, ROI slot Alt+1 CRUD, reload persistence & delete verified');
    `;
  },
};
