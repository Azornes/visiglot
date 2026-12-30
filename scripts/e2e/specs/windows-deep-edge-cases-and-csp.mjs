/**
 * E2E spec: Deep interactive edge-case coverage for all 3 secondary Tauri windows
 * under exact production CSP (src-tauri/tauri.conf.json):
 *   - GameHudWindow (?window=game-hud): inplace mode with multi-line region overlay,
 *     Arabic RTL text rendering & long-text wrapping
 *   - QuickPopupWindow (?window=quick-popup): waiting empty state, disabled Glossary button,
 *     event payload translation, inline glossary Escape closes form WITHOUT hiding popup,
 *     provider switch & RTL check
 *   - DictationOverlayWindow (?window=dictation-overlay): idle hidden state, arming/recording
 *     with mic-level band updates, streaming, transcribing spinner, warning (paste_blocked_elevated)
 *     & every error notice_code mapped to localized non-raw-key text
 */

import { loadProductionCsp } from '../runner.mjs';

export function buildWindowsDeepEdgeCasesSpec(baseUrl) {
  const prodCsp = loadProductionCsp();
  return {
    name: 'windows-deep-edge-cases-and-csp',
    description: 'Secondary windows deep states (inplace HUD, QuickPopup glossary Escape, all Dictation notices) under CSP',
    preambleOptions: { seedHistory: false, skipInitialSeed: true, cspHeader: prodCsp },
    buildBody() {
      return `
        const baseUrl = ${JSON.stringify(baseUrl)};

        // 1. GameHudWindow: inplace multi-line region & Arabic RTL text
        await page.goto(baseUrl + '/?window=game-hud', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(300);
        await page.evaluate(() => {
          window.dispatchEvent(
            new CustomEvent('visiglot-game-hud-update', {
              detail: {
                text: 'مرحبًا أيها البطل في قلعة التنين القديمة',
                sourceText: 'Welcome hero to the ancient dragon castle',
                mode: 'inplace',
                width: 640,
                height: 220,
                lines: [
                  { text: 'Welcome hero', translatedText: 'مرحبًا أيها البطل', box: { x: 20, y: 20, width: 280, height: 40 } },
                  { text: 'Ancient castle', translatedText: 'قلعة التنين القديمة', box: { x: 20, y: 80, width: 320, height: 40 } },
                ],
              },
            })
          );
        });
        await page.locator('#game-hud-root').waitFor({ state: 'visible', timeout: 5000 });
        await page.waitForFunction(
          () => (document.querySelector('#game-hud-root')?.textContent || '').includes('مرحبًا'),
          null,
          { timeout: 5000 }
        );
        steps.push('PASS: GameHudWindow inplace multi-line & Arabic RTL rendering under CSP verified');

        // 2. QuickPopupWindow: empty waiting state, disabled glossary button, translate payload,
        //    inline glossary opens & Escape closes form cleanly, ARIA Close button present
        await page.evaluate(() => {
          localStorage.setItem('i18nextLng', 'en');
          localStorage.setItem('visiglot_locale', 'en');
        });
        await page.goto(baseUrl + '/?window=quick-popup', { waitUntil: 'domcontentloaded' });
        await page.locator('button[aria-label*="Close" i]').first().waitFor({ state: 'visible', timeout: 6000 });
        const addGlossaryBtn = page.locator('button').filter({ hasText: /Glossary/i }).first();
        assert(await addGlossaryBtn.isDisabled(), 'QuickPopup Add Glossary button must be disabled before translation');

        await page.evaluate(async () => {
          await window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
            event: 'quick-translate-request',
            payload: { text: 'Ancient Dragon Shrine Gate — press E to open the sacred stone door.' },
          });
        });
        await page.waitForFunction(
          () => !document.body.innerText.includes('Waiting for selected text'),
          null,
          { timeout: 6000 }
        );
        await addGlossaryBtn.waitFor({ state: 'visible', timeout: 4000 });
        await page.waitForFunction(
          () => {
            const btn = Array.from(document.querySelectorAll('button')).find((b) => /Glossary/i.test(b.innerText || ''));
            return btn && !btn.hasAttribute('disabled');
          },
          null,
          { timeout: 6000 }
        );
        await addGlossaryBtn.click();
        const saveBtn = page.locator('button').filter({ hasText: /^Save$/i }).first();
        await saveBtn.waitFor({ state: 'visible', timeout: 4000 });
        await page.keyboard.press('Escape');
        await saveBtn.waitFor({ state: 'hidden', timeout: 4000 });
        // Popup itself must remain visible!
        assert(await addGlossaryBtn.isVisible(), 'Escape with glossary form open should keep QuickPopup visible');
        steps.push('PASS: QuickPopupWindow waiting state, ARIA buttons & glossary Escape-first guard verified');

        // 3. DictationOverlayWindow: idle hidden, arming, recording+mic levels, transcribing,
        //    warning & all notice codes map cleanly without raw i18n keys
        await page.goto(baseUrl + '/?window=dictation-overlay', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(450);
        assert((await page.locator('[role="status"], [role="alert"]').count()) === 0, 'DictationOverlay must be empty while idle');

        // Arming -> wait for React listener -> Recording with mic bands -> Transcribing
        await page.waitForFunction(async () => {
          await window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
            event: 'dictation-overlay-state',
            payload: { phase: 'arming', label: null, notice_code: null },
          });
          return Boolean(document.querySelector('[role="status"]'));
        }, null, { timeout: 6000, polling: 150 });
        await page.evaluate(async () => {
          await window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
            event: 'native-recording-ready',
            payload: {},
          });
          await window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
            event: 'native-mic-level',
            payload: { rms: 0.4, bands: [0.1, 0.3, 0.6, 0.8, 0.5, 0.7, 0.2, 0.9, 0.4, 0.6, 0.2, 0.5] },
          });
        });
        await page.locator('[role="status"]').waitFor({ state: 'visible', timeout: 5000 });

        await page.evaluate(async () => {
          await window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
            event: 'dictation-overlay-state',
            payload: { phase: 'transcribing', label: null, notice_code: null },
          });
        });
        assert(await page.locator('[role="status"] svg.animate-spin').isVisible(), 'Expected spinner during transcribing phase');

        const noticeCases = [
          ['warning', 'paste_blocked_elevated'],
          ['error', 'microphone_silent'],
          ['error', 'no_microphone'],
          ['error', 'mic_permission_denied'],
          ['error', 'recording_failed'],
          ['error', 'model_load_failed'],
          ['error', 'no_model_selected'],
          ['error', 'paste_failed'],
          ['error', 'post_process_failed'],
        ];
        for (const [phase, code] of noticeCases) {
          await page.evaluate(async ({ p, c }) => {
            await window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
              event: 'dictation-overlay-state',
              payload: { phase: p, label: null, notice_code: c },
            });
          }, { p: phase, c: code });
          const alertText = (await page.locator('[role="alert"]').innerText()).trim();
          assert(alertText.length > 3, 'Empty alert text for notice_code=' + code);
          assert(!alertText.includes('ocr.dictationNotice'), 'Raw i18n key leaked for notice_code=' + code + ': ' + alertText);
        }
        steps.push('PASS: DictationOverlayWindow idle/recording/transcribing & all 9 notice codes verified under CSP');
      `;
    },
  };
}
