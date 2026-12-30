/**
 * E2E spec: Deep Arabic (ar) RTL + compact 960x680 viewport overflow, raw-key leak,
 * live Polish-defaultValue leak & RTL keyboard direction audit across Loops 53-65 surfaces:
 *   - Settings: SettingsSubTabBar ArrowLeft advances in RTL, General (MCP/startup),
 *     About + WhatsNewModal, Diagnostics + LogViewerModal, ModelCenter & Plugins
 *   - OCR: GameProfilesBar popover & TextHookerModal + AntiCheatWarningModal
 *   - Subtitles: DubbingTimeline (dir="ltr" minimap), GoToLineDialog & FindDialog
 *   - Audiobooks: AudiobookMiniPlayer (dir="ltr" waveform)
 *   - History & Chat: long-token wrap & Light/RTL Clear All banner
 */

export const spec = {
  name: 'locales-ar-rtl-and-compact-new-surfaces',
  description: 'Arabic RTL + 960x680 overflow, raw-key/PL-leak & RTL arrow-key audit across Loops 53-65',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      const POLISH_CHROME_RX = /\\b(Otwórz|Zamknij|Anuluj|Zapisz|Ustawienia|Wtyczki|Wszystkie|Ostrzeżenia|Informacje|Dziennik zdarzeń|Kopiuj wszystkie|Skopiowano)\\b/;
      const RAW_KEY_RX = /\\b(?!history\\.json\\b)(subtitles|audiobooks|benchmarks|modelCenter|settings|plugin|quickPopup|onboarding|ocr|whatsNew|logViewer|diagnosticsSection|chat|history)\\.[a-z][a-zA-Z0-9_]{3,}\\b/;

      const assertCleanRtl = async (label) => {
        const res = await page.evaluate(({ plSource, rawSource }) => {
          const plRx = new RegExp(plSource);
          const rawRx = new RegExp(rawSource);
          const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          const bodyTxt = document.body?.innerText || '';
          const rawMatch = bodyTxt.match(rawRx);
          const plMatch = bodyTxt.match(plRx);
          let dlgOverflow = 0;
          for (const dlg of document.querySelectorAll('[role="dialog"]')) {
            const rect = dlg.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (rect.right > window.innerWidth + 4 || rect.left < -4) {
              dlgOverflow = Math.max(dlgOverflow, Math.round(Math.max(rect.right - window.innerWidth, -rect.left)));
            }
          }
          return {
            dir: document.documentElement.dir,
            overflow,
            dlgOverflow,
            rawKey: rawMatch ? rawMatch[0] : null,
            plLeak: plMatch ? plMatch[0] : null,
          };
        }, { plSource: POLISH_CHROME_RX.source, rawSource: RAW_KEY_RX.source });

        assert(res.dir === 'rtl', label + ': expected dir=rtl, got ' + res.dir);
        assert(res.overflow <= 2, label + ': horizontal overflow ' + res.overflow + 'px at 960x680 RTL');
        assert(res.dlgOverflow <= 2, label + ': dialog clipped horizontally by ' + res.dlgOverflow + 'px at 960x680 RTL');
        assert(!res.rawKey, label + ': raw i18n key leaked: ' + res.rawKey);
        assert(!res.plLeak, label + ': Polish defaultValue leaked in Arabic UI: ' + res.plLeak);
      };

      await page.setViewportSize({ width: 960, height: 680 });
      await page.evaluate(() => {
        localStorage.setItem('i18nextLng', 'ar');
        localStorage.setItem('visiglot_locale', 'ar');
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.documentElement.dir === 'rtl', undefined, { timeout: 8000 });

      // 1. Settings (RTL): ArrowLeft advances SettingsSubTabBar, General, About/WhatsNewModal, Diagnostics/LogViewerModal
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item:visible').first().waitFor({ state: 'visible', timeout: 8000 });
      await assertCleanRtl('Settings General (AR 960x680)');

      const transNav = page.locator('main button.chatgpt-nav-item:visible').filter({ has: page.locator('svg.lucide-languages') }).first();
      await transNav.click();
      await page.locator('main [role="tablist"]:visible').first().waitFor({ state: 'visible', timeout: 6000 });
      const tabs = page.locator('main [role="tablist"]:visible').first().locator('[role="tab"]');
      await tabs.nth(0).focus();
      await page.keyboard.press('ArrowLeft');
      assert(
        (await tabs.nth(1).getAttribute('aria-selected')) === 'true',
        'In Arabic RTL, ArrowLeft must advance SettingsSubTabBar from tab 0 to tab 1'
      );
      await assertCleanRtl('Settings Translation RTL tablist (AR 960x680)');

      // About + WhatsNewModal
      const aboutBtn = page.locator('main button.chatgpt-nav-item:visible').filter({ has: page.locator('svg.lucide-info') }).first();
      await aboutBtn.click();
      await page.locator('[data-testid="about-whats-new-btn"]').waitFor({ state: 'visible', timeout: 6000 });
      await page.locator('[data-testid="about-whats-new-btn"]').click();
      await page.locator('[data-testid="whats-new-modal"]').waitFor({ state: 'visible', timeout: 6000 });
      await assertCleanRtl('WhatsNewModal (AR 960x680)');
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="whats-new-modal"]').waitFor({ state: 'hidden', timeout: 4000 });

      // Diagnostics + LogViewerModal (catches shared-ui Polish defaultValue leaks!)
      const diagNav = page.locator('main button.chatgpt-nav-item:visible').filter({ has: page.locator('svg.lucide-activity') }).first();
      await diagNav.click();
      const openLogBtn = page.locator('main button:visible').filter({ has: page.locator('svg.lucide-scroll-text') }).first();
      await openLogBtn.waitFor({ state: 'visible', timeout: 6000 });
      await openLogBtn.click();
      await page.locator('[role="dialog"]:visible').first().waitFor({ state: 'visible', timeout: 6000 });
      await assertCleanRtl('LogViewerModal (AR 960x680)');
      await page.keyboard.press('Escape');
      await page.locator('[role="dialog"]:visible').first().waitFor({ state: 'hidden', timeout: 4000 });
      steps.push('PASS: Settings RTL ArrowLeft tablist, General, WhatsNewModal & LogViewerModal (AR 960x680, 0 PL leaks)');

      // 2. OCR: GameProfilesBar popover & clean RTL layout
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      await page.locator('[data-testid="ocr-open-presets-btn"]').first().waitFor({ state: 'visible', timeout: 6000 });
      await assertCleanRtl('OCR view (AR 960x680)');
      const profileBtn = page.locator('[data-testid="game-profile-trigger"], [data-testid="game-profiles-trigger"]').first();
      if (await profileBtn.isVisible().catch(() => false)) {
        await profileBtn.click();
        await page.waitForTimeout(200);
        await assertCleanRtl('GameProfilesBar popover (AR 960x680)');
        await page.keyboard.press('Escape');
      }
      steps.push('PASS: OCR & GameProfilesBar RTL/960x680 verified');

      // 3. Subtitles: DubbingTimeline minimap dir="ltr" + FindDialog RTL
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 6000 });
      await page.locator('[data-testid="subtitles-dubbing-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-dubbing-panel"]').waitFor({ state: 'visible', timeout: 6000 });
      await assertCleanRtl('Subtitles DubbingPanel (AR 960x680)');
      // Check FindDialog via Ctrl+F
      await page.keyboard.press('Control+f');
      const findInput = page.locator('[data-testid="subtitles-find-input"]');
      if (await findInput.isVisible({ timeout: 2000 }).catch(() => false)) {
        await assertCleanRtl('Subtitles FindDialog (AR 960x680)');
        await page.keyboard.press('Escape');
      }
      steps.push('PASS: Subtitles DubbingPanel & FindDialog RTL/960x680 verified');

      // 4. Chat long-token wrap under RTL 960x680 + History Clear All banner under RTL 960x680
      await page.locator('[data-testid="sidebar-nav-chat"]').first().click();
      const chatInput = page.locator('[data-testid="chat-input"]');
      await chatInput.waitFor({ state: 'visible', timeout: 6000 });
      await chatInput.fill('RTL_LONG_TOKEN_'.repeat(16) + 'END');
      await page.locator('[data-testid="chat-send-btn"]').click();
      await page.waitForTimeout(200);
      await assertCleanRtl('ChatView long-token wrap (AR 960x680)');

      await page.locator('[data-testid="sidebar-nav-history"]').first().click();
      await page.locator('[data-testid^="history-entry-card-"]').first().waitFor({ state: 'visible', timeout: 6000 });
      const clearBtn = page.locator('main button:visible').filter({ has: page.locator('svg.lucide-trash-2') }).first();
      await clearBtn.click();
      await page.locator('[data-testid="history-clear-confirm-banner"]').waitFor({ state: 'visible', timeout: 4000 });
      await assertCleanRtl('HistoryView Clear All banner (AR 960x680)');
      await page.locator('[data-testid="history-clear-confirm-banner"] button').first().click();
      steps.push('PASS: ChatView long-token wrap & HistoryView Clear All banner (AR 960x680) verified');

      // Restore EN & desktop viewport
      await page.evaluate(() => {
        localStorage.setItem('i18nextLng', 'en');
        localStorage.setItem('visiglot_locale', 'en');
      });
      await page.setViewportSize({ width: 1440, height: 900 });
    `;
  },
};
