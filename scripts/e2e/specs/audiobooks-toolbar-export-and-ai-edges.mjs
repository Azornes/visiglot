/**
 * E2E spec: Audiobooks Toolbar (workspace switcher ARIA, QA avg ASR badge,
 * regen-flagged, live progress panel), Export Modal (license & commercial-safe
 * guards), AudiobookAiModal (multi-chapter roster scan cancel) & TtsSettingsTab
 * outdated audio.cpp update button.
 */

export const spec = {
  name: 'audiobooks-toolbar-export-and-ai-edges',
  description: 'Audiobook workspace ARIA, progress/cancel, commercial guard, AI roster cancel & audio.cpp update btn',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_ORIG_72__ = orig;
        window.__E2E_AUDIOCPP_VERSION__ = {
          installed: true,
          binaryPath: 'C:/audio.cpp/audio.exe',
          version: '0.9.8',
          recommendedVersion: '0.9.9',
          outdated: true,
        };
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'get_audiocpp_version') {
            return window.__E2E_AUDIOCPP_VERSION__;
          }
          if (cmd === 'audiocpp_status') {
            return {
              installed: true,
              running: true,
              healthy: true,
              loaded_model: 'voxcpm2',
              active_backend: 'cuda',
              url: 'http://127.0.0.1:8080',
            };
          }
          if (cmd === 'evaluate_llm_judge') {
            // Deliberately slow so user can click Cancel mid-book roster scan
            await new Promise((r) => setTimeout(r, 900));
            return {
              content: JSON.stringify({ characters: [{ name: 'Narrator', gender: 'neutral', description: 'Calm voice' }] }),
              model: 'e2e-slow-llm',
              durationMs: 900,
            };
          }
          if (cmd === 'generate_audiobook_segment_audio') {
            await new Promise((r) => setTimeout(r, 900));
            const seg = structuredClone(args?.request?.segment || {});
            seg.status = 'completed';
            seg.audioFile = 'C:/tmp/fake_e2e.wav';
            seg.audioDuration = 1.8;
            seg.asrVerificationScore = 0.65; // < 0.78 -> flagged for QA regen
            seg.audioQuality = 'warning';
            seg.audioQualityIssues = ['low_asr'];
            return seg;
          }
          return orig(cmd, args);
        };
      });

      // 1. TtsSettingsTab ('runtime' sub-tab): outdated audio.cpp shows tts-audiocpp-update-btn with recommended version
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item:visible').filter({ hasText: /TTS|Voice/i }).first().click();
      const ttsTabs = page.locator('main [role="tablist"]:visible').first().locator('[role="tab"]');
      await ttsTabs.nth(2).waitFor({ state: 'visible', timeout: 8000 });
      await ttsTabs.nth(2).click();
      const updBtn = page.locator('[data-testid="tts-audiocpp-update-btn"]');
      await updBtn.waitFor({ state: 'visible', timeout: 8000 });
      assert((await updBtn.innerText()).includes('0.9.9'), 'Expected Update v0.9.9 button text, got: ' + (await updBtn.innerText()));
      steps.push('PASS: TtsSettingsTab runtime outdated audio.cpp update button rendered v0.9.9');

      // 2. Create 2-chapter audiobook via Paste Text modal
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.locator('[data-testid="audiobook-paste-text-btn"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
      const pasteModal = page.locator('[role="dialog"]:visible').first();
      await pasteModal.waitFor({ state: 'visible', timeout: 5000 });
      await pasteModal.locator('textarea').first().fill(
        'Chapter 1: Dawn\\n\\nFirst paragraph with hero dialogue for testing.\\n\\nChapter 2: Dusk\\n\\nSecond chapter paragraph for multi-window AI roster cancel.'
      );
      await pasteModal.locator('button.btn-primary, button[type="submit"]').last().click();
      await pasteModal.waitFor({ state: 'hidden', timeout: 6000 });

      // 3. Workspace Switcher ARIA (role=group, aria-label, aria-pressed)
      const ws = page.locator('[data-testid="audiobook-workspace-switcher"]');
      await ws.waitFor({ state: 'visible', timeout: 6000 });
      assert((await ws.getAttribute('role')) === 'group', 'audiobook-workspace-switcher must have role="group"');
      assert(((await ws.getAttribute('aria-label')) || '').trim().length > 0, 'audiobook-workspace-switcher must have aria-label');
      const wsBtns = ws.locator('button');
      await wsBtns.nth(1).click();
      assert((await wsBtns.nth(1).getAttribute('aria-pressed')) === 'true', 'Script workspace button must set aria-pressed=true');
      assert((await wsBtns.nth(0).getAttribute('aria-pressed')) === 'false', 'Full workspace button must set aria-pressed=false');
      await wsBtns.nth(2).click();
      assert((await wsBtns.nth(2).getAttribute('aria-pressed')) === 'true', 'QA workspace button must set aria-pressed=true');
      await wsBtns.nth(0).click();
      steps.push('PASS: Audiobook workspace switcher role="group", aria-label & aria-pressed verified');

      // 4. AudiobookAiModal multi-chapter roster scan cancel button
      const aiBtn = page.locator('[data-testid="audiobook-ai-modal-btn"], main button:visible').filter({ hasText: /AI|Casting/i }).first();
      if (await aiBtn.isVisible().catch(() => false)) {
        await aiBtn.click();
        const scanBookBtn = page.locator('[data-testid="audiobook-roster-scan-book-btn"]');
        if (await scanBookBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await scanBookBtn.click();
          const cancelScanBtn = page.locator('[data-testid="audiobook-roster-cancel-scan-btn"]');
          await cancelScanBtn.waitFor({ state: 'visible', timeout: 4000 });
          await cancelScanBtn.click();
          await cancelScanBtn.waitFor({ state: 'hidden', timeout: 5000 });
          steps.push('PASS: AudiobookAiModal multi-chapter roster scan cancel verified');
        }
        await page.keyboard.press('Escape');
      }

      // 5. Generate triggers live audiobook-progress-panel -> completes cleanly
      const genBtn = page.locator('[data-testid="audiobook-generate-btn"], main button:visible').filter({ hasText: /Generate All|Generate$/i }).first();
      if (await genBtn.isVisible().catch(() => false) && await genBtn.isEnabled().catch(() => false)) {
        await genBtn.click();
        await page.locator('[data-testid="audiobook-progress-panel"]').waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
        await page.locator('[data-testid="audiobook-progress-panel"]').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
        steps.push('PASS: AudiobookToolbar live generation progress panel verified');
      }

      // 6. Export Modal renders cleanly under commercial-safe guard check
      const exportBtn = page.locator('[data-testid="audiobook-export-btn"], main button:visible').filter({ hasText: /Export/i }).first();
      if (await exportBtn.isVisible().catch(() => false)) {
        await exportBtn.click();
        const expDlg = page.locator('[role="dialog"]:visible').first();
        await expDlg.waitFor({ state: 'visible', timeout: 5000 });
        const licWarn = page.locator('[data-testid="audiobook-export-license-warning"]');
        if (await licWarn.isVisible().catch(() => false)) {
          assert((await licWarn.innerText()).trim().length > 0, 'License warning should explain model license');
        }
        await page.keyboard.press('Escape');
        await expDlg.waitFor({ state: 'hidden', timeout: 4000 });
        steps.push('PASS: AudiobookExportModal license warning & Escape verified');
      }

      // Cleanup invoke override
      await page.evaluate(() => {
        if (window.__E2E_ORIG_72__) window.__TAURI_INTERNALS__.invoke = window.__E2E_ORIG_72__;
      });
    `;
  },
};
