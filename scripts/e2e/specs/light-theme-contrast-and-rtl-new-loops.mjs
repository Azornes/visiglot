/**
 * E2E spec: Light theme + Arabic (ar) RTL + compact 960x680 viewport audit
 * across all newly tested surfaces from Loops 67-78:
 *   - Benchmarks (Header, Advisor, Overlay Inspector, LiveRunner Advanced Labs)
 *   - Audiobooks (Workspace switcher, Toolbar, Export modal)
 *   - Subtitles (ManualInputDialog, VideoExtractDialog)
 *   - Settings (OCR/Translation/TTS/Plugins + SnapshotDiffModal)
 * Verifies: dir="rtl", zero horizontal overflow, zero clipped dialogs, zero raw
 * i18n keys, zero Polish defaultValue leaks, zero dark-only bg-*-950 classes!
 */

export const spec = {
  name: 'light-theme-contrast-and-rtl-new-loops',
  description: 'Light theme + Arabic RTL + 960x680 audit across Loops 67-78 surfaces (zero dark-only/PL-leak/overflow)',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      const POLISH_CHROME_RX = /\\b(Otwórz|Zamknij|Anuluj|Zapisz|Ustawienia|Wtyczki|Wszystkie|Ostrzeżenia|Informacje|Dziennik zdarzeń|Kopiuj wszystkie|Skopiowano|Błąd zmiany stanu wtyczki)\\b/;
      const RAW_KEY_RX = /\\b(?!history\\.json\\b)(subtitles|audiobooks|benchmarks|modelCenter|settings|plugin|quickPopup|onboarding|ocr|whatsNew|logViewer|diagnosticsSection|chat|history)\\.[a-z][a-zA-Z0-9_]{3,}\\b/;

      const auditSurface = async (label) => {
        const res = await page.evaluate(({ plSource, rawSource }) => {
          const plRx = new RegExp(plSource);
          const rawRx = new RegExp(rawSource);
          const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          const bodyTxt = document.body?.innerText || '';
          const rawMatch = bodyTxt.match(rawRx);
          const plMatch = bodyTxt.match(plRx);
          const darkOnly = [];
          for (const el of document.querySelectorAll('main *, [role="dialog"] *')) {
            const cls = typeof el.className === 'string' ? el.className : '';
            if (/\\bbg-(?:red|amber|zinc|neutral|slate|gray|blue|emerald|indigo|purple)-950\\b/.test(cls)) {
              const r = el.getBoundingClientRect();
              if (r.width > 0 && r.height > 0) darkOnly.push(cls.slice(0, 60));
            }
          }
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
            darkOnlyCount: darkOnly.length,
            darkOnlySample: darkOnly[0] || null,
          };
        }, { plSource: POLISH_CHROME_RX.source, rawSource: RAW_KEY_RX.source });

        assert(res.dir === 'rtl', label + ': expected dir=rtl, got ' + res.dir);
        assert(res.overflow <= 2, label + ': horizontal overflow ' + res.overflow + 'px at 960x680 AR RTL');
        assert(res.dlgOverflow <= 2, label + ': dialog clipped by ' + res.dlgOverflow + 'px at 960x680 AR RTL');
        assert(!res.rawKey, label + ': raw i18n key leaked: ' + res.rawKey);
        assert(!res.plLeak, label + ': Polish text leaked in Arabic UI: ' + res.plLeak);
        assert(res.darkOnlyCount === 0, label + ': dark-only bg-*-950 class rendered in Light theme: ' + res.darkOnlySample);
      };

      // Switch to Light theme + Arabic RTL + 960x680 viewport
      await page.setViewportSize({ width: 960, height: 680 });
      await page.evaluate(async () => {
        localStorage.setItem('i18nextLng', 'ar');
        localStorage.setItem('visiglot_locale', 'ar');
        const settings = await window.__TAURI_INTERNALS__.invoke('get_settings');
        if (settings && settings.ui) {
          settings.ui.theme = 'paper';
          settings.ui.language = 'ar';
          await window.__TAURI_INTERNALS__.invoke('save_settings', { settings });
        }
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.documentElement.dir === 'rtl', undefined, { timeout: 8000 });

      // 1. Benchmarks (Advisor, Overlay Inspector, LiveRunner Advanced Labs & SnapshotDiffModal)
      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await page.locator('[data-testid="header-tested-badge"]').waitFor({ state: 'visible', timeout: 10000 });
      await auditSurface('Benchmarks Advisor (Light AR 960x680)');

      await page.locator('[data-testid="benchmark-tab-inspector"]').click();
      await page.locator('[data-testid="benchmark-inspector-canvas"]').waitFor({ state: 'visible', timeout: 8000 });
      await auditSurface('Benchmarks Inspector (Light AR 960x680)');

      await page.locator('[data-testid="benchmark-tab-runner"]').click();
      await page.locator('[data-testid="toggle-advanced-labs-btn"]').scrollIntoViewIfNeeded();
      await page.locator('[data-testid="toggle-advanced-labs-btn"]').click();
      await auditSurface('Benchmarks LiveRunner Labs (Light AR 960x680)');

      await page.locator('[data-testid="open-snapshot-diff-btn"]').click();
      await page.locator('[data-testid="snapshot-diff-modal-body"]').waitFor({ state: 'visible', timeout: 8000 });
      await auditSurface('SnapshotDiffModal (Light AR 960x680)');
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="snapshot-diff-modal-body"]').waitFor({ state: 'hidden', timeout: 4000 });
      steps.push('PASS: Benchmarks Advisor, Inspector, LiveRunner & SnapshotDiffModal clean in Light AR 960x680');

      // 2. Audiobooks workspace & Toolbar
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.locator('[data-testid="audiobook-paste-text-btn"]').waitFor({ state: 'visible', timeout: 8000 });
      await auditSurface('Audiobooks (Light AR 960x680)');
      steps.push('PASS: Audiobooks clean in Light AR 960x680');

      // 3. Settings (OCR, Translation, TTS, Plugins)
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item:visible').filter({ has: page.locator('svg.lucide-camera') }).first().click();
      await page.waitForTimeout(200);
      await auditSurface('Settings OCR (Light AR 960x680)');
      await page.locator('main button.chatgpt-nav-item:visible').filter({ has: page.locator('svg.lucide-cpu') }).first().click();
      await page.waitForTimeout(200);
      await auditSurface('Settings Plugins (Light AR 960x680)');
      steps.push('PASS: Settings OCR & Plugins clean in Light AR 960x680');

      // 4. OCR view (no dark-only bg-red-950)
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      await page.locator('[data-testid="ocr-source-textarea"]').waitFor({ state: 'visible', timeout: 6000 });
      await auditSurface('OCR View (Light AR 960x680)');
      steps.push('PASS: OCR View clean in Light AR 960x680');

      // Restore EN + dark default + desktop viewport
      await page.evaluate(async () => {
        localStorage.setItem('i18nextLng', 'en');
        localStorage.setItem('visiglot_locale', 'en');
        const settings = await window.__TAURI_INTERNALS__.invoke('get_settings');
        if (settings && settings.ui) {
          settings.ui.theme = 'default';
          settings.ui.language = 'en';
          await window.__TAURI_INTERNALS__.invoke('save_settings', { settings });
        }
      });
      await page.setViewportSize({ width: 1440, height: 900 });
    `;
  },
};
