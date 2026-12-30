/**
 * E2E spec: Benchmarks HUD & Stability Advanced Labs (untested controls from
 * HudStabilityLabsSection.tsx) + Loop 67 regressions:
 *   - Noisy OCR E2E sample selection, live cleaner preview & score comparison
 *   - HUD Multi-Block Batching pack selection & metrics strip
 *   - 2-Stage Hybrid Pipeline vs 1-Stage OCR combo selection & gain report
 *   - Pre-Flight Scraper Health Check (stubbed external HTTP) & status badges
 *   - usePluginReloader failure path must NOT call window.alert and must show
 *     inline localized error without Polish leaks
 *   - OcrView error footer button uses semantic theme variables (no dark-only bg-red-950)
 */

export const spec = {
  name: 'benchmarks-hud-stability-labs',
  description: 'Noisy OCR E2E, HUD batch, 2-stage hybrid, scraper preflight & plugin-reload/error-theme regressions',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // Stub external endpoints so lab runs are 100% deterministic offline
      await page.route('https://api.ocr.space/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            IsErroredOnProcessing: false,
            ParsedResults: [
              {
                ParsedText: 'Ancient Shrine Gate',
                TextOverlay: {
                  Lines: [
                    {
                      LineText: 'Ancient Shrine Gate',
                      MinTop: 10,
                      MaxHeight: 16,
                      Words: [
                        { WordText: 'Ancient', Left: 4, Top: 10, Width: 50, Height: 14 },
                      ],
                    },
                  ],
                },
              },
            ],
          }),
        });
      });
      await page.route('https://translate.googleapis.com/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([[['Brama Starożytnej Świątyni', 'Ancient Shrine Gate', null, null, 1]]]),
        });
      });

      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await page.locator('[data-testid="benchmark-tab-runner"]').waitFor({ state: 'visible', timeout: 10000 });
      await page.locator('[data-testid="benchmark-tab-runner"]').click();

      const toggleLabs = page.locator('[data-testid="toggle-advanced-labs-btn"]');
      await toggleLabs.scrollIntoViewIfNeeded();
      await toggleLabs.click();

      // Filter to HUD, 2-Stage Hybrid group
      const hudGroupBtn = page.locator('[data-testid="advanced-labs-section"] button').filter({ hasText: /HUD, 2-Stage Hybrid/i }).first();
      await hudGroupBtn.waitFor({ state: 'visible', timeout: 6000 });
      await hudGroupBtn.click();

      // 1. Noisy OCR E2E lab: switch sample, verify cleaner preview changes & run test
      const noisySelect = page.locator('select[aria-label="Noisy OCR sample"]');
      await noisySelect.waitFor({ state: 'visible', timeout: 6000 });
      const noisyOpts = await noisySelect.evaluate((el) => Array.from(el.querySelectorAll('option')).map((o) => o.value));
      assert(noisyOpts.length >= 2, 'Expected >= 2 noisy OCR samples, got ' + noisyOpts.length);
      const noisyCard = noisySelect.locator('xpath=ancestor::div[contains(@class, "flex-col")][1]');
      const previewBefore = (await noisyCard.innerText()).trim();
      await noisySelect.selectOption(noisyOpts[1]);
      await page.waitForTimeout(100);
      const previewAfter = (await noisyCard.innerText()).trim();
      assert(previewBefore !== previewAfter, 'Switching noisy OCR sample must update cleaner preview text');

      const noisyBtn = page.locator('[data-testid="run-noisy-ocr-e2e-btn"]');
      await noisyBtn.scrollIntoViewIfNeeded();
      await noisyBtn.click();
      await page.waitForFunction(() => {
        const btn = document.querySelector('[data-testid="run-noisy-ocr-e2e-btn"]');
        const card = btn?.closest('div.flex-col');
        return card && /\\d+(?:\\.\\d+)?\\s*→\\s*\\d+(?:\\.\\d+)?/.test(card.textContent || '');
      }, undefined, { timeout: 15000 });
      steps.push('PASS: Noisy OCR E2E sample switcher, cleaner preview & score delta verified');

      // 2. HUD Multi-Block Batching lab
      const batchLab = page.locator('[data-testid="hud-batch-lab"]');
      await batchLab.scrollIntoViewIfNeeded();
      const batchSel = batchLab.locator('select');
      const batchOpts = await batchSel.evaluate((el) => Array.from(el.querySelectorAll('option')).map((o) => o.value));
      assert(batchOpts.length >= 1, 'Expected HUD batch packs in select');
      if (batchOpts.length >= 2) {
        await batchSel.selectOption(batchOpts[1]);
      }
      await page.locator('[data-testid="run-hud-batch-btn"]').click();
      const batchResult = page.locator('[data-testid="hud-batch-result"]');
      await batchResult.waitFor({ state: 'visible', timeout: 15000 });
      const batchTxt = (await batchResult.innerText()).trim();
      assert(/%/.test(batchTxt) && /\\/100/.test(batchTxt), 'HUD batch result should show percentages and /100 rating: ' + batchTxt);
      steps.push('PASS: HUD Multi-Block Batching pack selection & metrics verified');

      // 3. 2-Stage Hybrid Pipeline vs 1-Stage OCR
      const hybridLab = page.locator('[data-testid="hybrid-pipeline-lab"]');
      await hybridLab.scrollIntoViewIfNeeded();
      const hybridSel = page.locator('[data-testid="hybrid-combo-select"]');
      const hybridOpts = await hybridSel.evaluate((el) => Array.from(el.querySelectorAll('option')).map((o) => o.value));
      assert(hybridOpts.length >= 1, 'Expected hybrid combo presets');
      if (hybridOpts.length >= 2) {
        await hybridSel.selectOption(hybridOpts[1]);
      }
      await page.locator('[data-testid="run-hybrid-pipeline-btn"]').click();
      const hybridResult = page.locator('[data-testid="hybrid-pipeline-result"]');
      await hybridResult.waitFor({ state: 'visible', timeout: 15000 });
      const hybridTxt = (await hybridResult.innerText()).trim();
      assert(/\\/100/.test(hybridTxt) && /ms/i.test(hybridTxt), 'Hybrid pipeline result should report scores and timing: ' + hybridTxt);
      steps.push('PASS: 2-Stage Hybrid vs 1-Stage OCR comparison verified');

      // 4. Pre-Flight Scraper Health Check
      const preflightLab = page.locator('[data-testid="scraper-preflight-lab"]');
      await preflightLab.scrollIntoViewIfNeeded();
      await page.locator('[data-testid="run-scraper-preflight-btn"]').click();
      const preflightResult = page.locator('[data-testid="scraper-preflight-result"]');
      await preflightResult.waitFor({ state: 'visible', timeout: 20000 });
      const preflightTxt = (await preflightResult.innerText()).trim();
      assert(/\\d+\\/\\d+/.test(preflightTxt) && /%/.test(preflightTxt), 'Preflight report should show alive count and percentage: ' + preflightTxt);
      steps.push('PASS: Pre-Flight Scraper Health Check executed & rendered counts');

      // 5. Regression: usePluginReloader toggle failure uses inline banner (no window.alert, no PL leak)
      await page.evaluate(() => {
        window.__E2E_ALERT_COUNT__ = 0;
        window.alert = () => {
          window.__E2E_ALERT_COUNT__ += 1;
        };
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_ORIG_INVOKE_67__ = orig;
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'toggle_dynamic_translator' || cmd === 'toggle_dynamic_ocr_engine') {
            throw new Error('E2E simulated plugin toggle failure');
          }
          if (cmd === 'reload_dynamic_translators') {
            throw new Error('E2E simulated reload failure');
          }
          return orig(cmd, args);
        };
      });

      await page.locator('aside button.sidebar-nav-item').last().click();
      const pluginsNav = page.locator('main button.chatgpt-nav-item:visible').filter({ hasText: /Plugins/i }).first();
      await pluginsNav.waitFor({ state: 'visible', timeout: 6000 });
      await pluginsNav.click();
      await page.locator('main button:visible').first().waitFor({ state: 'visible', timeout: 6000 });

      const reloadDynBtn = page.locator('main button:visible').filter({ hasText: /Reload/i }).first();
      if (await reloadDynBtn.isVisible().catch(() => false)) {
        await reloadDynBtn.click();
        await page.waitForTimeout(250);
      }
      const alertCount = await page.evaluate(() => window.__E2E_ALERT_COUNT__);
      assert(alertCount === 0, 'Plugin reloader must never call blocking window.alert(), got ' + alertCount);
      const bodyTxt = await page.locator('main').innerText();
      assert(!/Błąd zmiany stanu wtyczki|Błąd:\\s*E2E/.test(bodyTxt), 'Plugin reloader leaked Polish error prefix in EN locale');

      // Also verify toggle failure inside Plugins if a dynamic switch exists
      const dynSwitchLabel = page.locator('main label:visible').filter({ has: page.locator('input[role="switch"]') }).first();
      if (await dynSwitchLabel.isVisible().catch(() => false)) {
        await dynSwitchLabel.click();
        await page.waitForTimeout(200);
        const alertAfterToggle = await page.evaluate(() => window.__E2E_ALERT_COUNT__);
        assert(alertAfterToggle === 0, 'Plugin toggle error must never call blocking window.alert()');
      }

      // Restore invoke
      await page.evaluate(() => {
        if (window.__E2E_ORIG_INVOKE_67__) {
          window.__TAURI_INTERNALS__.invoke = window.__E2E_ORIG_INVOKE_67__;
        }
      });
      steps.push('PASS: usePluginReloader avoids window.alert & Polish error leaks');

      // 6. Regression: OcrView error footer button uses semantic CSS vars (no hardcoded bg-red-950)
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      await page.locator('[data-testid="ocr-source-textarea"]').waitFor({ state: 'visible', timeout: 6000 });
      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_OCR_ORIG__ = orig;
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'translate_text') {
            throw new Error('Simulated OCR translation error');
          }
          return orig(cmd, args);
        };
      });
      await page.locator('[data-testid="ocr-source-textarea"]').fill('Test error styling line');
      const translateBtn = page.locator('main button:visible').filter({ hasText: /^Translate$/i }).first();
      if (await translateBtn.isVisible().catch(() => false)) {
        await translateBtn.click();
        await page.waitForTimeout(300);
      }
      const hasDarkOnlyRed = await page.evaluate(() =>
        Array.from(document.querySelectorAll('main button')).some((b) => (b.className || '').includes('bg-red-950'))
      );
      assert(!hasDarkOnlyRed, 'OcrView error footer button must not use hardcoded dark-only bg-red-950');
      await page.evaluate(() => {
        if (window.__E2E_OCR_ORIG__) {
          window.__TAURI_INTERNALS__.invoke = window.__E2E_OCR_ORIG__;
        }
      });
      steps.push('PASS: OcrView error footer button uses theme-safe semantic styling');
    `;
  },
};
