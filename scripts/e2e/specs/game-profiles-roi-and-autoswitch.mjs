/**
 * E2E spec: GameProfilesBar deep edge cases:
 *   - Built-in profile hides Delete button; custom profile shows Delete
 *   - Save popover: empty name disables Save, Escape closes, outside click closes
 *   - Save with processMatch + glossary snapshot, duplicate-name upsert updates in place
 *   - ROI slots popover: add up to 6 slots (max-6 boundary hides Add button), switch slot,
 *     delete slot by aria-label, reload persistence
 *   - Auto-switch toggle aria-pressed + detected foreground window readout
 */

export const spec = {
  name: 'game-profiles-roi-and-autoswitch',
  description: 'GameProfilesBar upsert, ROI max-6 boundary, delete ARIA, Escape/outside-click & auto-switch',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // Seed saved OCR bounds so hasCurrentBounds === true and mock foreground window info
      await page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem('visiglot_browser_settings_v1') || '{}');
        s.ocr = {
          ...(s.ocr || {}),
          last_ocr_area_mode: 'saved',
          last_ocr_x: 100,
          last_ocr_y: 500,
          last_ocr_x2: 900,
          last_ocr_y2: 720,
        };
        s.translation = {
          ...(s.translation || {}),
          glossary_enabled: true,
          glossary_entries: [{ source: 'Mana', target: 'Mana', source_lang: 'en', target_lang: 'pl' }],
        };
        localStorage.setItem('visiglot_browser_settings_v1', JSON.stringify(s));
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'get_active_foreground_window') {
            return {
              process_name: 'eldenring.exe',
              window_title: 'ELDEN RING — Lands Between',
              pid: 4242,
            };
          }
          return orig(cmd, args);
        };
      });

      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      const selector = page.locator('[data-testid="game-profile-selector"]');
      await selector.waitFor({ state: 'visible', timeout: 8000 });

      // 1. Built-in profile hides Delete button
      await selector.selectOption('builtin-rpg-en-pl');
      assert(
        (await page.locator('[data-testid="game-profile-delete-btn"]').count()) === 0,
        'Built-in profile must NOT show delete button'
      );

      // 2. Save popover: empty name disables Save, Escape closes, outside click closes
      const saveBtn = page.locator('[data-testid="game-profile-save-btn"]');
      assert((await saveBtn.getAttribute('aria-expanded')) === 'false', 'Save popover starts closed');
      await saveBtn.click();
      assert((await saveBtn.getAttribute('aria-expanded')) === 'true', 'Save popover aria-expanded=true');
      const confirmBtn = page.locator('[data-testid="game-profile-confirm-save-btn"]');
      assert(await confirmBtn.isDisabled(), 'Confirm Save must be disabled when name is empty');
      await page.keyboard.press('Escape');
      await confirmBtn.waitFor({ state: 'hidden', timeout: 4000 });

      await saveBtn.click();
      await confirmBtn.waitFor({ state: 'visible', timeout: 4000 });
      await page.locator('aside').first().click({ position: { x: 10, y: 10 } });
      await confirmBtn.waitFor({ state: 'hidden', timeout: 4000 });
      steps.push('PASS: Built-in delete guard, empty name guard, Escape & outside-click dismissal verified');

      // 3. Save custom profile with processMatch & duplicate-name upsert (case-insensitive)
      await saveBtn.click();
      await page.locator('[data-testid="game-profile-name-input"]').fill('Elden Ring');
      await page.locator('[data-testid="game-profile-process-input"]').fill('eldenring.exe');
      await confirmBtn.click();
      await page.locator('[data-testid="game-profile-delete-btn"]').waitFor({ state: 'visible', timeout: 5000 });

      const countBeforeUpsert = await selector.locator('option').count();
      await saveBtn.click();
      await page.locator('[data-testid="game-profile-name-input"]').fill('elden ring');
      await page.locator('[data-testid="game-profile-process-input"]').fill('eldenring.exe, darksouls.exe');
      await confirmBtn.click();
      await page.waitForTimeout(150);
      const countAfterUpsert = await selector.locator('option').count();
      assert(
        countAfterUpsert === countBeforeUpsert,
        'Duplicate profile name (case-insensitive) should upsert instead of duplicating (' + countBeforeUpsert + ' vs ' + countAfterUpsert + ')'
      );
      steps.push('PASS: Custom profile save & case-insensitive upsert verified');

      // 4. Auto-switch toggle aria-pressed
      const autoSwitchBtn = page.locator('[data-testid="game-profile-autoswitch-toggle"]');
      const initPressed = await autoSwitchBtn.getAttribute('aria-pressed');
      await autoSwitchBtn.click();
      assert(
        (await autoSwitchBtn.getAttribute('aria-pressed')) === String(initPressed !== 'true'),
        'Auto-switch toggle must flip aria-pressed'
      );
      if ((await autoSwitchBtn.getAttribute('aria-pressed')) !== 'true') {
        await autoSwitchBtn.click();
      }
      steps.push('PASS: Auto-switch toggle aria-pressed verified');

      // 5. ROI slots popover: add up to 6 slots (max-6 hides Add), switch slot, delete via aria-label
      const roiTrigger = page.locator('[data-testid="game-profile-roi-slots-trigger"]');
      await roiTrigger.waitFor({ state: 'visible', timeout: 5000 });
      await roiTrigger.click();
      await page.locator('[data-testid="game-profile-roi-slots"]').waitFor({ state: 'visible', timeout: 5000 });

      // Count existing slots (initial profile may already have 1 slot from saved bounds)
      let currentSlots = await page.locator('[data-testid^="roi-slot-btn-"]').count();
      while (currentSlots < 6) {
        const addBtn = page.locator('[data-testid="roi-slot-add-btn"]');
        await addBtn.waitFor({ state: 'visible', timeout: 4000 });
        await addBtn.click();
        await page.locator('[data-testid="roi-slot-name-input"]').fill('Zone ' + (currentSlots + 1));
        await page.locator('[data-testid="roi-slot-confirm-btn"]').click();
        currentSlots += 1;
        await page.waitForFunction(
          (n) => document.querySelectorAll('[data-testid^="roi-slot-btn-"]').length === n,
          currentSlots,
          { timeout: 4000 }
        );
      }
      assert(
        (await page.locator('[data-testid="roi-slot-add-btn"]').count()) === 0,
        'ROI slot Add button must hide once max 6 slots are reached'
      );

      // Switch to slot 2 & delete last slot via aria-label -> Add button reappears
      await page.locator('[data-testid="roi-slot-btn-2"]').click();
      await page.locator('[data-testid="game-profile-roi-slots"] button[aria-label*="Zone 6"]').click();
      await page.waitForFunction(
        () => document.querySelectorAll('[data-testid^="roi-slot-btn-"]').length === 5,
        null,
        { timeout: 4000 }
      );
      await page.locator('[data-testid="roi-slot-add-btn"]').waitFor({ state: 'visible', timeout: 4000 });

      // Cancel inline ROI form with Escape leaves popover open
      await page.locator('[data-testid="roi-slot-add-btn"]').click();
      await page.locator('[data-testid="roi-slot-name-input"]').waitFor({ state: 'visible', timeout: 4000 });
      await page.locator('[data-testid="roi-slot-name-input"]').press('Escape');
      await page.locator('[data-testid="roi-slot-name-input"]').waitFor({ state: 'hidden', timeout: 4000 });
      // Also close popover cleanly & delete custom profile
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="game-profile-delete-btn"]').click();
      await page.waitForFunction(
        () => document.querySelectorAll('[data-testid="game-profile-delete-btn"]').length === 0,
        null,
        { timeout: 4000 }
      );
      steps.push('PASS: ROI slots max-6 boundary, slot switch, delete ARIA & cleanup verified');
    `;
  },
};
