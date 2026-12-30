/**
 * E2E spec: MultiResultGrid/MultiResultCard deep edge cases (per-card glossary
 * handoff, Set as Main baseline switch, diff toggle aria-pressed, partial error
 * card hiding diff toolbar) + TextHookerModal search/filter/empty state +
 * AntiCheatWarningModal (including MiddleCardGameHook dropdown guard, Escape
 * stacking over TextHookerModal, Safe Switch to OCR, and Proceed Anyway).
 */

export const spec = {
  name: 'ocr-multi-diff-and-anticheat',
  description: 'MultiResultGrid error/glossary/main-switch & TextHooker AntiCheatWarningModal flows',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // Install deterministic IPC interceptor wrapping tauriBrowserPolyfill
      await page.evaluate(() => {
        const origInvoke = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_MULTI_MODE__ = 'two_ok';
        window.__E2E_ATTACHED_PIDS__ = [];
        window.__E2E_HOOK_ATTACHED__ = null;
        window.__E2E_HOOK_PROCS__ = [
          {
            pid: 1001,
            name: 'vn_game.exe',
            title: 'Safe Visual Novel',
            is_anticheat_protected: false,
            anticheat_name: null,
          },
          {
            pid: 2002,
            name: 'ac_game.exe',
            title: 'Protected Online RPG',
            is_anticheat_protected: true,
            anticheat_name: 'EasyAntiCheat',
          },
        ];

        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'translate_text_multi') {
            if (window.__E2E_MULTI_MODE__ === 'one_ok_one_err') {
              return [
                {
                  provider: 'mymemory',
                  success: true,
                  text: 'Brama Starożytnej Świątyni Smoka',
                  duration_ms: 42,
                  error: null,
                },
                {
                  provider: 'dynamic:tartunlp',
                  success: false,
                  text: '',
                  duration_ms: 15,
                  error: 'Rate limit 429 from TartuNLP endpoint',
                },
              ];
            }
            return [
              {
                provider: 'mymemory',
                success: true,
                text: 'Brama Starożytnej Świątyni Smoka',
                duration_ms: 45,
                error: null,
              },
              {
                provider: 'dynamic:tartunlp',
                success: true,
                text: 'Wrota Pradawnego Sanktuarium Smoka',
                duration_ms: 68,
                error: null,
              },
            ];
          }
          if (cmd === 'get_hookable_processes') {
            return window.__E2E_HOOK_PROCS__;
          }
          if (cmd === 'attach_text_hook') {
            window.__E2E_ATTACHED_PIDS__.push(args?.pid);
            const proc = window.__E2E_HOOK_PROCS__.find((p) => p.pid === args?.pid);
            window.__E2E_HOOK_ATTACHED__ = {
              is_attached: true,
              pid: args?.pid ?? null,
              process_name: args?.processName || proc?.name || 'unknown.exe',
            };
            return null;
          }
          if (cmd === 'get_text_hook_status') {
            return window.__E2E_HOOK_ATTACHED__ || { is_attached: false, pid: null, process_name: null };
          }
          if (cmd === 'detach_text_hook') {
            window.__E2E_HOOK_ATTACHED__ = { is_attached: false, pid: null, process_name: null };
            return null;
          }
          return origInvoke(cmd, args);
        };
      });

      // 1. MultiResultGrid deep edge cases: baseline badge, diff aria-pressed, Set as Main, per-card glossary
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      await page.locator('[data-testid="ocr-input-mode-text"]').first().click();
      await page.locator('[data-testid="ocr-source-textarea"]').first().fill('Ancient Dragon Shrine Gate');
      await page.locator('[data-testid="ocr-translation-mode-multi"]').first().click();
      await page.locator('[data-testid="multi-translator-selector-bar"]').waitFor({ state: 'visible', timeout: 5000 });

      const altChip = page.locator('[data-testid="multi-trans-chip-dynamic:tartunlp"]').first();
      await altChip.waitFor({ state: 'visible', timeout: 5000 });
      if ((await altChip.getAttribute('aria-pressed')) !== 'true') {
        await altChip.click();
      }
      await page.locator('[data-testid="ocr-translate-text-btn"]').first().click();

      const diffToggle = page.locator('[data-testid="multi-diff-toggle"]').first();
      await diffToggle.waitFor({ state: 'visible', timeout: 6000 });
      assert((await diffToggle.getAttribute('aria-pressed')) === 'false', 'Diff toggle should start with aria-pressed=false');
      await diffToggle.click();
      assert((await diffToggle.getAttribute('aria-pressed')) === 'true', 'Diff toggle should become aria-pressed=true');
      assert((await page.locator('[data-testid^="multi-baseline-badge-"]').count()) === 1, 'Expected exactly 1 baseline badge');

      // Per-card Quick Glossary opens pre-filled with TartuNLP card text (not MyMemory)
      const altGlossaryBtn = page.locator('[data-testid="multi-glossary-btn-dynamic:tartunlp"]').first();
      await altGlossaryBtn.waitFor({ state: 'visible', timeout: 5000 });
      await altGlossaryBtn.click();
      await page.locator('[data-testid="quick-glossary-form"]').waitFor({ state: 'visible', timeout: 5000 });
      const targetVal = await page.locator('[data-testid="quick-glossary-target-input"]').inputValue();
      assert(
        targetVal.includes('Wrota Pradawnego'),
        'Per-card glossary button should prefill TartuNLP translation, got: ' + targetVal
      );
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="quick-glossary-form"]').waitFor({ state: 'hidden', timeout: 5000 });

      // Set TartuNLP card as Main -> baseline badge should move to dynamic:tartunlp
      const altCard = page.locator('[data-testid="multi-result-card-dynamic:tartunlp"]').first();
      await altCard.locator('button').filter({ hasText: /Main|Główny/i }).first().click();
      await page.locator('[data-testid="multi-baseline-badge-dynamic:tartunlp"]').waitFor({ state: 'visible', timeout: 5000 });

      // Toggle diff off -> no diff highlight marks remain
      await diffToggle.click();
      assert((await diffToggle.getAttribute('aria-pressed')) === 'false', 'Diff toggle should toggle back to false');
      assert((await page.locator('mark[data-diff="changed"]').count()) === 0, 'Diff marks should clear when diff is turned off');
      steps.push('PASS: MultiResultGrid baseline, per-card glossary, Set as Main & diff toggle verified');

      // 2. Partial error in Multi mode: error card renders message & diff toolbar hides when only 1 succeeds
      await page.evaluate(() => { window.__E2E_MULTI_MODE__ = 'one_ok_one_err'; });
      await page.locator('[data-testid="ocr-translate-text-btn"]').first().click();
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="multi-result-card-dynamic:tartunlp"]')?.textContent || '').includes('Rate limit 429'),
        null,
        { timeout: 6000 }
      );
      assert(
        (await page.locator('[data-testid="multi-diff-toolbar"]').count()) === 0,
        'Diff toolbar must be hidden when fewer than 2 providers succeed'
      );
      steps.push('PASS: MultiResultGrid partial error card & hidden diff toolbar verified');

      // 3. Game Hook MiddleCard dropdown Anti-Cheat guard (must NOT bypass warning modal!)
      await page.locator('[data-testid="ocr-input-mode-game_hook"]').first().click();
      const hookSelect = page.locator('#game-process-select');
      await hookSelect.waitFor({ state: 'visible', timeout: 6000 });
      await page.locator('[data-tooltip="Refresh process list"], [title="Refresh process list"], [aria-label="Refresh process list"]').first().click();
      await page.waitForFunction(
        () => Array.from(document.querySelectorAll('#game-process-select option')).some((o) => o.value === '2002'),
        null,
        { timeout: 5000 }
      );
      await hookSelect.selectOption('2002');
      const acBody = page.locator('[data-testid="anti-cheat-warning-body"]');
      await acBody.waitFor({ state: 'visible', timeout: 6000 });
      const acText = await acBody.innerText();
      assert(acText.includes('EasyAntiCheat') && acText.includes('Protected Online RPG'), 'AntiCheat modal should name process and EasyAntiCheat');
      assert(
        (await page.evaluate(() => window.__E2E_ATTACHED_PIDS__.length)) === 0,
        'Selecting Anti-Cheat process in dropdown must NOT attach before confirmation'
      );
      await page.keyboard.press('Escape');
      await acBody.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: MiddleCardGameHook dropdown enforces AntiCheatWarningModal before attach');

      // 4. TextHookerModal search/filter/empty state + Escape stacking + Safe Switch + Proceed
      await hookSelect.selectOption('__open_modal__');
      const searchInput = page.locator('[data-testid="text-hooker-search-input"]');
      await searchInput.waitFor({ state: 'visible', timeout: 6000 });
      await page.locator('[data-testid="text-hooker-proc-1001"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="text-hooker-proc-2002"]').waitFor({ state: 'visible', timeout: 5000 });

      await searchInput.fill('2002');
      assert((await page.locator('[data-testid="text-hooker-proc-1001"]').count()) === 0, 'PID filter 2002 should hide PID 1001');
      assert((await page.locator('[data-testid="text-hooker-proc-2002"]').count()) === 1, 'PID filter 2002 should keep PID 2002');

      await searchInput.fill('no_such_process_xyz');
      assert((await page.locator('[data-testid^="text-hooker-proc-"]').count()) === 0, 'Non-matching filter should show empty list');
      await searchInput.fill('');
      await page.locator('[data-testid="text-hooker-proc-2002"]').waitFor({ state: 'visible', timeout: 4000 });

      // Clicking anti-cheat row opens warning modal on top; Escape closes only warning modal
      await page.locator('[data-testid="text-hooker-proc-2002"]').click();
      await acBody.waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await acBody.waitFor({ state: 'hidden', timeout: 5000 });
      assert(await searchInput.isVisible(), 'Escape on AntiCheatWarningModal should keep TextHookerModal open');

      // Re-open AntiCheatWarningModal -> Safe Switch to Screen OCR closes both and changes mode
      await page.locator('[data-testid="text-hooker-proc-2002"]').click();
      await page.locator('[data-testid="anti-cheat-switch-ocr-btn"]').click();
      await acBody.waitFor({ state: 'hidden', timeout: 5000 });
      await searchInput.waitFor({ state: 'hidden', timeout: 5000 });
      assert(
        (await page.evaluate(() => window.__E2E_ATTACHED_PIDS__.length)) === 0,
        'Safe Switch to OCR must never call attach_text_hook'
      );

      // Re-open Game Hook -> Proceed Anyway calls attach_text_hook with PID 2002, then Detach works
      await page.locator('[data-testid="ocr-input-mode-game_hook"]').first().click();
      await page.locator('#game-process-select').selectOption('__open_modal__');
      await page.locator('[data-testid="text-hooker-proc-2002"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="text-hooker-proc-2002"]').click();
      await page.locator('[data-testid="anti-cheat-proceed-btn"]').click();
      await page.waitForFunction(
        () => window.__E2E_ATTACHED_PIDS__.length === 1 && window.__E2E_ATTACHED_PIDS__[0] === 2002,
        null,
        { timeout: 5000 }
      );
      const detachBtn = page.locator('[data-tooltip="Detach game process"], [title="Detach game process"], button:has-text("Detach")').first();
      await detachBtn.waitFor({ state: 'visible', timeout: 5000 });
      await detachBtn.click();
      await page.waitForFunction(
        () => window.__E2E_HOOK_ATTACHED__ && window.__E2E_HOOK_ATTACHED__.is_attached === false,
        null,
        { timeout: 5000 }
      );
      await page.locator('[data-testid="ocr-input-mode-screen"]').first().click();
      steps.push('PASS: TextHookerModal search/filter, AntiCheat Escape stacking, Safe Switch & Proceed/Detach verified');
    `;
  },
};
