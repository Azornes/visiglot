/**
 * E2E spec: TTS audio.cpp worker limit inputs (max models, idle unload,
 * restart every N) reload persistence + Subtitles Video Export Mux
 * (>1.8x speedup warning & ∞ toggle, pick buttons, reset defaults).
 */

export const spec = {
  name: 'tts-audiocpp-and-subtitle-mux',
  description: 'TTS audio.cpp limits persistence & Dubbing/Video Mux >1.8x speedup warning',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // 1. Settings -> TTS -> audio.cpp worker limits persistence
      const settingsNav = page.locator('aside button').filter({ hasText: /Settings/i }).last();
      await settingsNav.click();
      const ttsNav = page.locator('button.chatgpt-nav-item:visible').filter({ hasText: /TTS|Voice|Dubbing/i }).first();
      await ttsNav.waitFor({ state: 'visible', timeout: 8000 });
      await ttsNav.click();

      const maxModels = page.locator('[data-testid="tts-audiocpp-max-models-input"]');
      if (!(await maxModels.isVisible().catch(() => false))) {
        const runtimeSubTab = page.locator('main button:visible').filter({ hasText: /Dubbing & Hardware/i }).first();
        await runtimeSubTab.waitFor({ state: 'visible', timeout: 8000 });
        await runtimeSubTab.click();
      }
      await maxModels.waitFor({ state: 'visible', timeout: 8000 });
      await maxModels.scrollIntoViewIfNeeded();
      await maxModels.fill('3');
      const idleInput = page.locator('[data-testid="tts-audiocpp-idle-unload-input"]');
      await idleInput.fill('450');
      const restartEvery = page.locator('[data-testid="tts-audiocpp-restart-every-input"]');
      await restartEvery.fill('60');

      const saveBtn = page.locator('button:visible').filter({ hasText: /Save Settings|Save changes|^Save$/i }).first();
      await saveBtn.waitFor({ state: 'visible', timeout: 5000 });
      await saveBtn.click();
      await page.waitForFunction(() => {
        const raw = localStorage.getItem('visiglot_browser_settings_v1');
        return Boolean(raw && JSON.parse(raw)?.tts?.audiocpp_max_loaded_models === 3);
      }, null, { timeout: 5000 });

      // Reload & verify persisted
      await page.reload({ waitUntil: 'domcontentloaded' });
      const persistedTts = await page.evaluate(() => {
        const raw = localStorage.getItem('visiglot_browser_settings_v1');
        return raw ? JSON.parse(raw).tts || null : null;
      });
      assert(persistedTts && persistedTts.audiocpp_max_loaded_models === 3, 'Expected max_loaded_models=3 after reload, got ' + JSON.stringify(persistedTts));
      assert(persistedTts.audiocpp_idle_unload_sec === 450, 'Expected idle_unload_sec=450 after reload');
      assert(persistedTts.audiocpp_restart_every_n === 60, 'Expected restart_every_n=60 after reload');
      steps.push('PASS: TTS audio.cpp limits (max=3, idle=450s, restart/60) persisted across reload');

      // 2. Subtitles -> Dubbing Studio -> Reset defaults + Video Export Mux >1.8x warning
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });

      await page.locator('[data-testid="subtitles-dubbing-toggle-btn"]').click();
      const muxBtn = page.locator('button:visible').filter({ hasText: /Mux|Video Export|Export Video/i }).first();
      if (await muxBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await muxBtn.click();
      }
      const resetDefaultsBtn = page.locator('[data-testid="dubbing-export-reset-defaults-btn"]');
      if (await resetDefaultsBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
        await resetDefaultsBtn.click();
        steps.push('PASS: Dubbing export reset-defaults button clicked');
      }

      // Check VideoExportMuxView controls if mounted
      const pickVideo = page.locator('[data-testid="dubbing-mux-pick-video-btn"]');
      if (await pickVideo.isVisible({ timeout: 3000 }).catch(() => false)) {
        assert(await page.locator('[data-testid="dubbing-mux-pick-audio-btn"]').isVisible(), 'Audio pick button should be visible');
        // Click ∞ unlimited speedup button and confirm >1.8x warning badge appears
        const infBtn = page.locator('button:visible').filter({ hasText: /^∞$/ }).first();
        if (await infBtn.isVisible().catch(() => false)) {
          await infBtn.click();
          await page.locator('[data-testid="dubbing-max-speed-warning"]').waitFor({ state: 'visible', timeout: 5000 });
          await infBtn.click();
          steps.push('PASS: Video Export Mux >1.8x speedup warning triggered via ∞ toggle');
        }
      }
    `;
  },
};
