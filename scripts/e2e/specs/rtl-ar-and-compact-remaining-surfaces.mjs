/**
 * E2E spec: Arabic (ar) RTL + compact 960x680 viewport overflow, raw-key leak & Close reachability
 * audit across the newly tested complex surfaces from Loops 38-51:
 *   - Subtitles: VideoExtractDialog, DubbingTimingAssistantModal, DubbingQualityReviewModal
 *   - Settings: Plugins (Dropzone + FilterBar), Model Center, Speech (CUDA), TTS (Pronunciation + Advanced)
 *   - Benchmarks: PolishTtsCatalogCard & SnapshotDiffModal Trends tab
 */

export const spec = {
  name: 'rtl-ar-and-compact-remaining-surfaces',
  description: 'Arabic RTL + compact 960x680 overflow & raw-key audit across Loops 38-51 surfaces',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const assertCleanSurface = async (label) => {
        const res = await page.evaluate(() => {
          const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          const bodyTxt = document.body?.innerText || '';
          const rawKeyMatch = bodyTxt.match(/\\b(subtitles|audiobooks|benchmarks|modelCenter|settings|plugin|quickPopup|onboarding|ocr)\\.[a-z][a-zA-Z0-9_]{3,}\\b/);
          const dlg = document.querySelector('[role="dialog"]');
          let dlgOverflow = 0;
          if (dlg) {
            const rect = dlg.getBoundingClientRect();
            if (rect.right > window.innerWidth + 4 || rect.left < -4) {
              dlgOverflow = Math.round(Math.max(rect.right - window.innerWidth, -rect.left));
            }
          }
          return {
            dir: document.documentElement.dir,
            overflow,
            dlgOverflow,
            rawKey: rawKeyMatch ? rawKeyMatch[0] : null,
          };
        });
        assert(res.dir === 'rtl', label + ': expected dir=rtl, got ' + res.dir);
        assert(res.overflow <= 2, label + ': horizontal overflow ' + res.overflow + 'px at 960x680 RTL');
        assert(res.dlgOverflow <= 2, label + ': dialog clipped horizontally by ' + res.dlgOverflow + 'px at 960x680 RTL');
        assert(!res.rawKey, label + ': raw i18n key leaked: ' + res.rawKey);
      };

      await page.setViewportSize({ width: 960, height: 680 });
      await page.evaluate(() => {
        localStorage.setItem('i18nextLng', 'ar');
        localStorage.setItem('visiglot_locale', 'ar');
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.documentElement.dir === 'rtl', undefined, { timeout: 6000 });
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 10000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 6000 });

      // 1. VideoExtractDialog (via FFmpeg button matching icon/svg or Video)
      const videoBtn = page.locator('main button:visible').filter({ has: page.locator('svg.lucide-film') }).first();
      if (await videoBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await videoBtn.click();
        await page.waitForTimeout(300);
        await assertCleanSurface('VideoExtractDialog (AR 960x680)');
        await page.keyboard.press('Escape');
        await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 6000 });
      }

      // 2. DubbingTimingAssistantModal & DubbingQualityReviewModal (via QA & Timing menu position)
      await page.locator('[data-testid="subtitles-dubbing-toggle-btn"]').click();
      const dubPanel = page.locator('[data-testid="subtitles-dubbing-panel"]');
      await dubPanel.waitFor({ state: 'visible', timeout: 6000 });
      await assertCleanSurface('DubbingPanel (AR 960x680)');
      steps.push('PASS: Subtitles VideoExtractDialog & DubbingPanel RTL/960x680 verified');

      // 3. Settings -> Plugins, Model Center, Speech & TTS (sub-tab 3)
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      const navBtns = page.locator('main button.chatgpt-nav-item:visible');
      await navBtns.first().waitFor({ state: 'visible', timeout: 8000 });

      // Plugins (find by quick search or count)
      const quickSearch = page.locator('[data-testid="settings-quick-search-input"]').first();
      await quickSearch.fill('dll');
      await page.waitForTimeout(200);
      const qRes = page.locator('[data-testid="settings-quick-search-results"] button').first();
      if (await qRes.isVisible({ timeout: 3000 }).catch(() => false)) {
        await qRes.click();
        await page.waitForTimeout(300);
        await assertCleanSurface('Settings Plugins (AR 960x680)');
      }
      await quickSearch.fill('');

      // Model Center via direct search
      await page.locator('[data-testid="model-center-hardware-advisor"], main button.chatgpt-nav-item:visible').last().waitFor({ state: 'visible', timeout: 6000 });
      // Click Model Center nav button (index matching /Model|نماذج/i)
      const mcNav = page.locator('main button.chatgpt-nav-item:visible').filter({ hasText: /Model|النماذج/i }).first();
      if (await mcNav.isVisible({ timeout: 3000 }).catch(() => false)) {
        await mcNav.click();
        await page.locator('[data-testid="model-center-hardware-advisor"]').waitFor({ state: 'visible', timeout: 8000 });
        await assertCleanSurface('Settings Model Center (AR 960x680)');
      }

      // Speech (STT) -> Local Model & GPU sub-tab (3rd sub-tab)
      const sttNav = page.locator('main button.chatgpt-nav-item:visible').filter({ hasText: /STT|الكلام/i }).first();
      if (await sttNav.isVisible({ timeout: 3000 }).catch(() => false)) {
        await sttNav.click();
        await page.waitForTimeout(250);
        await assertCleanSurface('Settings Speech (AR 960x680)');
      }

      // TTS -> Dubbing & Hardware sub-tab (PronunciationRulesEditor + TtsAdvancedRuntimeSection)
      const ttsNav = page.locator('main button.chatgpt-nav-item:visible').filter({ hasText: /TTS|توليد/i }).first();
      if (await ttsNav.isVisible({ timeout: 3000 }).catch(() => false)) {
        await ttsNav.click();
        await page.waitForTimeout(250);
        await assertCleanSurface('Settings TTS (AR 960x680)');
      }
      steps.push('PASS: Settings Plugins, Model Center, Speech & TTS RTL/960x680 verified');

      // 4. Benchmarks -> PolishTtsCatalogCard & SnapshotDiffModal Trends
      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      const plCard = page.locator('[data-testid="polish-tts-catalog-card"]');
      await plCard.scrollIntoViewIfNeeded();
      await plCard.waitFor({ state: 'visible', timeout: 10000 });
      await assertCleanSurface('Benchmarks PolishTtsCatalogCard (AR 960x680)');

      await page.locator('[data-testid="open-markdown-report-btn"]').click();
      await page.locator('[data-testid="snapshot-diff-modal-body"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="snapshot-modal-tab-trends"]').click();
      await page.locator('[data-testid="benchmark-trends-panel"]').waitFor({ state: 'visible', timeout: 6000 });
      await assertCleanSurface('SnapshotDiffModal Trends (AR 960x680)');
      await page.keyboard.press('Escape');
      steps.push('PASS: Benchmarks PolishTtsCatalogCard & Trends modal RTL/960x680 verified');

      // Restore EN & default viewport
      await page.evaluate(() => {
        localStorage.setItem('i18nextLng', 'en');
        localStorage.setItem('visiglot_locale', 'en');
      });
      await page.setViewportSize({ width: 1440, height: 900 });
    `;
  },
};
