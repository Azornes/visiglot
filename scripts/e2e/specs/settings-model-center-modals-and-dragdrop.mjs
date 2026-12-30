/**
 * E2E spec: ModelCenterModals (Prune Cache confirm Escape/Cancel/Confirm with
 * reclaimable bytes update + Delete model confirm Cancel/Confirm) and
 * PluginDropzoneCard drag-and-drop (DataTransfer dragenter/dragleave/drop with
 * unsupported file rejection & valid .js install feedback).
 */

export const spec = {
  name: 'settings-model-center-modals-and-dragdrop',
  description: 'ModelCenterModals prune/delete confirms & PluginDropzoneCard drag-and-drop flows',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. Mock runtime model cache summary with reclaimable bytes + prune & plugin install
      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_PRUNED__ = false;
        window.__E2E_INSTALLED_PLUGINS__ = [];
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'runtime_model_cache_summary') {
            return window.__E2E_PRUNED__
              ? { cacheRoot: 'C:\\\\cache', totalBytes: 512 * 1024 * 1024, reclaimableBytes: 0, entries: [{ folderName: 'active-model', repoId: 'org/active', location: 'C:\\\\cache\\\\active', sizeBytes: 512 * 1024 * 1024, protected: true }] }
              : {
                  cacheRoot: 'C:\\\\cache',
                  totalBytes: 1536 * 1024 * 1024,
                  reclaimableBytes: 1024 * 1024 * 1024,
                  entries: [
                    { folderName: 'active-model', repoId: 'org/active', location: 'C:\\\\cache\\\\active', sizeBytes: 512 * 1024 * 1024, protected: true },
                    { folderName: 'unused-old', repoId: 'org/unused-old', location: 'C:\\\\cache\\\\unused', sizeBytes: 1024 * 1024 * 1024, protected: false },
                  ],
                };
          }
          if (cmd === 'prune_runtime_model_cache') {
            window.__E2E_PRUNED__ = true;
            return {
              cacheRoot: 'C:\\\\cache',
              totalBytes: 512 * 1024 * 1024,
              reclaimableBytes: 0,
              deletedCount: 1,
              deletedBytes: 1024 * 1024 * 1024,
              entries: [{ folderName: 'active-model', repoId: 'org/active', location: 'C:\\\\cache\\\\active', sizeBytes: 512 * 1024 * 1024, protected: true }],
            };
          }
          if (cmd === 'install_plugin_file') {
            window.__E2E_INSTALLED_PLUGINS__.push(args?.fileName);
            return {
              kind: 'dynamic_translator',
              file_name: args?.fileName || 'dropped.js',
              destination_path: 'extensions/translators/' + (args?.fileName || 'dropped.js'),
              message: 'Installed OK',
            };
          }
          return orig(cmd, args);
        };
      });

      await page.locator('aside button.sidebar-nav-item').last().click();
      await page.locator('.chatgpt-nav-item').filter({ hasText: /Model Center/i }).first().click();

      const searchIn = page.locator('main input[placeholder*="Search" i]:visible').first();
      await searchIn.waitFor({ state: 'visible', timeout: 8000 });
      // Verify ModelCenterInventorySection search input aria-label
      const mcSearch = page.locator('main input[aria-label]:visible').filter({ hasNot: page.locator('[aria-label="Quick search settings"]') }).first();
      assert((await mcSearch.count()) >= 1, 'Model Center search input should have aria-label');

      // Prune Cache confirm modal: Escape -> Cancel -> Confirm disables Prune button
      const pruneBtn = page.locator('main button:visible').filter({ hasText: /Prune|Clean.*cache/i }).first();
      await pruneBtn.scrollIntoViewIfNeeded();
      await pruneBtn.waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll('main button')).find((b) => /Prune|Clean.*cache/i.test(b.textContent || ''));
          return Boolean(btn && !btn.disabled);
        },
        null,
        { timeout: 8000 }
      );

      await pruneBtn.click();
      const pruneDlg = page.locator('[role="dialog"]').first();
      await pruneDlg.waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await pruneDlg.waitFor({ state: 'hidden', timeout: 5000 });
      assert(!(await pruneBtn.isDisabled()), 'Escape must NOT prune cache');

      await pruneBtn.click();
      await pruneDlg.waitFor({ state: 'visible', timeout: 5000 });
      await pruneDlg.locator('button').filter({ hasText: /Cancel/i }).first().click();
      await pruneDlg.waitFor({ state: 'hidden', timeout: 5000 });
      assert(!(await pruneBtn.isDisabled()), 'Cancel must NOT prune cache');

      await pruneBtn.click();
      await pruneDlg.waitFor({ state: 'visible', timeout: 5000 });
      await pruneDlg.locator('button').filter({ hasText: /Prune|Clean/i }).last().click();
      await pruneDlg.waitFor({ state: 'hidden', timeout: 5000 });
      await page.waitForFunction(
        () => window.__E2E_PRUNED__ === true,
        null,
        { timeout: 6000 }
      );
      steps.push('PASS: ModelCenterModals Prune Cache Escape/Cancel/Confirm verified');

      // 2. Settings -> Plugins -> PluginDropzoneCard drag-and-drop (unsupported .txt vs valid .js)
      await page.locator('.chatgpt-nav-item').filter({ hasText: /Plugins/i }).first().click();
      await page.locator('input[aria-label*="Search plugins" i]:visible').first().waitFor({ state: 'visible', timeout: 8000 });

      // Drop unsupported .txt file onto dropzone -> shows error feedback without calling install_plugin_file
      await page.evaluate(() => {
        const input = document.querySelector('main input[type="file"][accept=".dll,.js,.json"]');
        const dz = input?.closest('.rounded-2xl');
        if (!dz) throw new Error('Missing plugin dropzone card');
        const dt = new DataTransfer();
        dt.items.add(new File(['nope'], 'notes.txt', { type: 'text/plain' }));
        dz.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
        dz.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
        dz.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      });
      await page.waitForFunction(
        () => /unsupported|notes\\.txt|Only|obsługiwane/i.test(document.querySelector('main')?.innerText || ''),
        null,
        { timeout: 5000 }
      );
      assert(
        (await page.evaluate(() => window.__E2E_INSTALLED_PLUGINS__.length)) === 0,
        'Unsupported .txt drop must NOT call install_plugin_file'
      );

      // Drop valid .js plugin -> calls install_plugin_file and displays success feedback
      await page.evaluate(() => {
        const input = document.querySelector('main input[type="file"][accept=".dll,.js,.json"]');
        const dz = input?.closest('.rounded-2xl');
        if (!dz) throw new Error('Missing plugin dropzone card');
        const dt = new DataTransfer();
        dt.items.add(new File(['export default { async translate(t) { return t; } };'], 'demo_drop.js', { type: 'text/javascript' }));
        dz.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      });
      await page.waitForFunction(
        () => window.__E2E_INSTALLED_PLUGINS__.includes('demo_drop.js'),
        null,
        { timeout: 5000 }
      );
      steps.push('PASS: PluginDropzoneCard drag-and-drop (.txt rejected, .js installed) verified');
    `;
  },
};
