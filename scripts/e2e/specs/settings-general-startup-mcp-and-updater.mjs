/**
 * E2E spec: GeneralSettingsTab startup/behavior switches persistence across reload,
 * Live MCP Bridge start/stop toggle with port readout & error handling, plus
 * About tab updater states (unconfigured, up_to_date, available + Install button,
 * install failure & check error) with role="status"/"alert" a11y checks.
 */

export const spec = {
  name: 'settings-general-startup-mcp-and-updater',
  description: 'General startup switches reload persistence, Live MCP Bridge toggle & About updater states',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. GeneralSettingsTab: toggle startup/behavior switches -> Save -> reload -> verify persistence
      await page.locator('aside button.sidebar-nav-item').last().click();
      await page.locator('.chatgpt-nav-item').filter({ hasText: /^General$/i }).first().click();

      const switchLabels = [
        'Launch at login',
        'Start minimized in tray',
        'Default full window',
        'System tray',
        'Confirm before exiting',
        'Offline mode (block HF downloads)',
      ];

      const beforeStates = {};
      for (const lbl of switchLabels) {
        const input = page.locator('main input[role="switch"][aria-label="' + lbl + '"]').first();
        await input.waitFor({ state: 'attached', timeout: 6000 });
        beforeStates[lbl] = await input.isChecked();
        await input.locator('xpath=ancestor::label[1]').click();
        const afterClick = await input.isChecked();
        assert(afterClick === !beforeStates[lbl], 'Switch "' + lbl + '" did not toggle');
      }

      // Click visible Save settings button
      const saveBtn = page.locator('button:visible').filter({ hasText: /Save settings/i }).first();
      await saveBtn.click();
      await page.waitForTimeout(300);

      // Reload & verify ALL 6 switches persisted
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('aside button.sidebar-nav-item').last().click();
      await page.locator('.chatgpt-nav-item').filter({ hasText: /^General$/i }).first().click();
      for (const lbl of switchLabels) {
        const input = page.locator('main input[role="switch"][aria-label="' + lbl + '"]').first();
        await input.waitFor({ state: 'attached', timeout: 6000 });
        const reloaded = await input.isChecked();
        assert(
          reloaded === !beforeStates[lbl],
          'Switch "' + lbl + '" did not persist across reload (expected ' + !beforeStates[lbl] + ', got ' + reloaded + ')'
        );
      }
      steps.push('PASS: All 6 GeneralSettingsTab startup/behavior switches toggled & persisted across reload');

      // 2. Live MCP Bridge start/stop lifecycle via IPC interceptor
      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_MCP_RUNNING__ = false;
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'get_live_mcp_bridge_status') {
            return window.__E2E_MCP_RUNNING__
              ? { running: true, host: '127.0.0.1', port: 54399 }
              : { running: false, host: '127.0.0.1' };
          }
          if (cmd === 'start_live_mcp_bridge') {
            if (window.__E2E_MCP_FAIL__) {
              throw new Error('Port bind refused');
            }
            window.__E2E_MCP_RUNNING__ = true;
            return { running: true, host: '127.0.0.1', port: 54399 };
          }
          if (cmd === 'stop_live_mcp_bridge') {
            window.__E2E_MCP_RUNNING__ = false;
            return { running: false, host: '127.0.0.1' };
          }
          return orig(cmd, args);
        };
      });

      const mcpBtn = page.locator('[data-testid="settings-live-mcp-toggle-btn"]');
      await mcpBtn.waitFor({ state: 'visible', timeout: 6000 });
      assert(/Start/i.test(await mcpBtn.innerText()), 'MCP button should start in Start state');
      await mcpBtn.click();
      await page.waitForFunction(
        () => {
          const btn = document.querySelector('[data-testid="settings-live-mcp-toggle-btn"]');
          const mainTxt = document.querySelector('main')?.innerText || '';
          return btn && /Stop/i.test(btn.textContent || '') && mainTxt.includes('54399');
        },
        null,
        { timeout: 5000 }
      );
      await mcpBtn.click();
      await page.waitForFunction(
        () => /Start/i.test(document.querySelector('[data-testid="settings-live-mcp-toggle-btn"]')?.textContent || ''),
        null,
        { timeout: 5000 }
      );
      // Error path must surface inline role="alert" instead of unhandled rejection
      await page.evaluate(() => { window.__E2E_MCP_FAIL__ = true; });
      await mcpBtn.click();
      const mcpAlert = page.locator('main [role="alert"]:visible').filter({ hasText: /Port bind refused/i }).first();
      await mcpAlert.waitFor({ state: 'visible', timeout: 5000 });
      await page.evaluate(() => { window.__E2E_MCP_FAIL__ = false; });
      steps.push('PASS: Live MCP Bridge start/port-readout/stop & error alert verified');

      // 3. About tab updater states: unconfigured, up_to_date, available (+ install error), check error
      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_UPDATE_MODE__ = 'unconfigured';
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'check_app_update') {
            if (window.__E2E_UPDATE_MODE__ === 'error') {
              throw new Error('Network offline during update check');
            }
            if (window.__E2E_UPDATE_MODE__ === 'up_to_date') {
              return { status: 'up_to_date', current_version: '3.1.3', latest_version: '3.1.3', endpoint: 'https://example.invalid' };
            }
            if (window.__E2E_UPDATE_MODE__ === 'available') {
              return { status: 'available', current_version: '3.1.3', latest_version: '3.2.0', endpoint: 'https://example.invalid' };
            }
            return { status: 'unconfigured', current_version: '3.1.3', latest_version: null, endpoint: 'https://example.invalid' };
          }
          if (cmd === 'install_app_update') {
            throw new Error('Signature verification failed');
          }
          return orig(cmd, args);
        };
      });

      await page.locator('.chatgpt-nav-item').filter({ hasText: /^About$/i }).first().click();
      const checkBtn = page.locator('[data-testid="about-check-update-btn"]');
      const statusEl = page.locator('[data-testid="about-update-status"]');
      await checkBtn.waitFor({ state: 'visible', timeout: 6000 });

      // unconfigured -> role="status"
      await checkBtn.click();
      await statusEl.waitFor({ state: 'visible', timeout: 5000 });
      assert((await statusEl.getAttribute('role')) === 'status', 'Non-error update status must have role="status"');
      assert((await page.locator('[data-testid="about-install-update-btn"]').count()) === 0, 'Install button must be hidden when unconfigured');

      // up_to_date
      await page.evaluate(() => { window.__E2E_UPDATE_MODE__ = 'up_to_date'; });
      await checkBtn.click();
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="about-update-status"]')?.textContent || '').includes('3.1.3'),
        null,
        { timeout: 5000 }
      );

      // available -> install button visible -> install error switches to role="alert"
      await page.evaluate(() => { window.__E2E_UPDATE_MODE__ = 'available'; });
      await checkBtn.click();
      const installBtn = page.locator('[data-testid="about-install-update-btn"]');
      await installBtn.waitFor({ state: 'visible', timeout: 5000 });
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="about-update-status"]')?.textContent || '').includes('3.2.0'),
        null,
        { timeout: 5000 }
      );
      await installBtn.click();
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="about-update-status"]')?.textContent || '').includes('Signature verification failed'),
        null,
        { timeout: 5000 }
      );
      assert((await statusEl.getAttribute('role')) === 'alert', 'Update error must have role="alert"');

      // check error
      await page.evaluate(() => { window.__E2E_UPDATE_MODE__ = 'error'; });
      await checkBtn.click();
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="about-update-status"]')?.textContent || '').includes('Network offline'),
        null,
        { timeout: 5000 }
      );
      assert((await statusEl.getAttribute('role')) === 'alert', 'Check failure must have role="alert"');
      steps.push('PASS: About updater unconfigured/up_to_date/available/install-error/check-error states & ARIA verified');
    `;
  },
};
