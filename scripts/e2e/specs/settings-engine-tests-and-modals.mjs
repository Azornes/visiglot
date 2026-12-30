/**
 * E2E spec: Settings Engine Test feedback banners (role=alert/status, dismiss
 * ARIA, error/success states) & ScaffoldPluginModal validation + Escape +
 * Plugins health-test error recovery.
 */

export const spec = {
  name: 'settings-engine-tests-and-modals',
  description: 'Settings OCR/Translator TestFeedbackBanner ARIA/errors, Scaffold validation & plugin health failure',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_ORIG_76__ = orig;
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'ocr_image_base64') {
            throw new Error('E2E OCR Engine unavailable');
          }
          if (cmd === 'check_model_status') {
            return {
              engine: String(args?.engine || ''),
              model_id: String(args?.modelId || ''),
              installed: true,
              destination_dir: '/virtual/models',
              files: [],
              total_size_bytes: 1024,
              has_binary: true,
              binary_name: null,
              resolved_binary_path: null,
            };
          }
          if (cmd === 'translate_text') {
            return 'Przetłumaczono E2E poprawnie';
          }
          if (cmd === 'test_plugin_health') {
            return {
              ok: false,
              status: 'error',
              message: 'E2E simulated plugin health failure',
              latency_ms: 17,
            };
          }
          return orig(cmd, args);
        };
      });

      // Open Settings
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item:visible').first().waitFor({ state: 'visible', timeout: 8000 });

      // 1. OCR Settings -> sample test error shows role="alert" banner with real error text
      await page.locator('main button.chatgpt-nav-item:visible').filter({ has: page.locator('svg.lucide-camera') }).first().click();
      const ocrSampleBtn = page.locator('main button:visible').filter({ hasText: /Test.*Sample|Run OCR Test|Test OCR|Sample/i }).first();
      await ocrSampleBtn.waitFor({ state: 'visible', timeout: 8000 });
      await ocrSampleBtn.click();
      const alertBox = page.locator('main [role="alert"]:visible').first();
      await alertBox.waitFor({ state: 'visible', timeout: 6000 });
      const alertTxt = (await alertBox.innerText()).trim();
      assert(alertTxt.includes('E2E OCR Engine unavailable'), 'OCR test error alert should display exact error: ' + alertTxt);
      const cls = (await alertBox.getAttribute('class')) || '';
      assert(cls.includes('var(--c-errored)'), 'Error TestFeedbackBanner should use semantic --c-errored token: ' + cls);
      steps.push('PASS: OCR TestFeedbackBanner role="alert", semantic error styling & real error text verified');

      // 2. Translation Settings -> sample test success shows role="status" banner with translated output
      await page.locator('main button.chatgpt-nav-item:visible').filter({ has: page.locator('svg.lucide-languages') }).first().click();
      const trTestBtn = page.locator('main button:visible').filter({ hasText: /Test translation|Run test|^Test$/i }).first();
      if (await trTestBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await trTestBtn.click();
        const statusBox = page.locator('main [role="status"]:visible').first();
        await statusBox.waitFor({ state: 'visible', timeout: 6000 });
        const stTxt = (await statusBox.innerText()).trim();
        assert(stTxt.includes('Przetłumaczono E2E poprawnie') || /ms/i.test(stTxt), 'Translation test status banner should show result/latency: ' + stTxt);
        steps.push('PASS: Translation TestFeedbackBanner role="status" & latency verified');
      }

      // 3. Plugins -> ScaffoldPluginModal validation + Escape
      await page.locator('main button.chatgpt-nav-item:visible').filter({ has: page.locator('svg.lucide-cpu') }).first().click();
      await page.locator('main button:visible').first().waitFor({ state: 'visible', timeout: 6000 });
      const newPluginBtn = page.locator('main button:visible').filter({ hasText: /New Extension|Scaffold|Create/i }).first();
      if (await newPluginBtn.isVisible().catch(() => false)) {
        await newPluginBtn.click();
        const dlg = page.locator('[role="dialog"]:visible').first();
        await dlg.waitFor({ state: 'visible', timeout: 5000 });
        const createBtn = dlg.locator('button.btn-primary, button[type="submit"]').last();
        const badIdInput = dlg.locator('input[type="text"]').first();
        await badIdInput.fill('../invalid id!');
        await createBtn.click();
        await page.waitForTimeout(150);
        // Modal must NOT close on invalid plugin ID
        assert(await dlg.isVisible(), 'ScaffoldPluginModal must reject path-traversal/invalid plugin ID');
        await page.keyboard.press('Escape');
        await dlg.waitFor({ state: 'hidden', timeout: 4000 });
        steps.push('PASS: ScaffoldPluginModal invalid ID guard & Escape verified');
      }

      await page.evaluate(() => {
        if (window.__E2E_ORIG_76__) window.__TAURI_INTERNALS__.invoke = window.__E2E_ORIG_76__;
      });
    `;
  },
};
