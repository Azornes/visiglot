/**
 * E2E spec: Production CSP enforcement (loaded directly from src-tauri/tauri.conf.json)
 * and all 3 secondary Tauri window routes (`?window=game-hud`, `?window=quick-popup`,
 * `?window=dictation-overlay`).
 */

import { loadProductionCsp } from '../runner.mjs';

export function buildWindowsAndCspSpec(baseUrl) {
  const prodCsp = loadProductionCsp();
  return {
    name: 'windows-and-csp',
    description: 'Production CSP header check & GameHUD/QuickPopup/DictationOverlay routes',
    preambleOptions: { seedHistory: false, skipInitialSeed: true, cspHeader: prodCsp },
    buildBody() {
      return `
        const baseUrl = ${JSON.stringify(baseUrl)};

        // 1. Main app under exact production CSP from src-tauri/tauri.conf.json
        await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
        await page.locator('aside').first().waitFor({ state: 'visible', timeout: 10000 });
        await page.waitForTimeout(300);

        const inlineScripts = await page.evaluate(() => {
          return Array.from(document.querySelectorAll('script'))
            .filter((el) => !el.getAttribute('src') && (el.textContent || '').trim().length > 0)
            .map((el) => (el.textContent || '').trim().slice(0, 80));
        });
        assert(
          inlineScripts.length === 0,
          'Production HTML must not contain inline scripts under strict CSP, found: ' + JSON.stringify(inlineScripts)
        );
        steps.push('PASS: Main app booted under exact production CSP with 0 inline scripts and 0 violations');

        // 2. Game HUD secondary window (?window=game-hud)
        await page.goto(baseUrl + '/?window=game-hud', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(350);
        await page.evaluate(() => {
          window.dispatchEvent(
            new CustomEvent('visiglot-game-hud-update', {
              detail: {
                text: 'Quest Updated: Enter the Shrine',
                sourceText: 'Misja zaktualizowana: Wejdź do świątyni',
                mode: 'floating',
                width: 420,
                height: 70,
              },
            })
          );
        });
        const hudRoot = page.locator('#game-hud-root');
        await hudRoot.waitFor({ state: 'visible', timeout: 5000 });
        await page.waitForFunction(
          () => (document.querySelector('#game-hud-root')?.textContent || '').includes('Quest Updated: Enter the Shrine'),
          null,
          { timeout: 5000 }
        );
        await hudRoot.hover();
        const lockBtn = hudRoot.locator('button').filter({ has: page.locator('svg.lucide-unlock, svg.lucide-lock') }).first();
        await lockBtn.waitFor({ state: 'visible', timeout: 5000 });
        await lockBtn.click();
        steps.push('PASS: GameHudWindow (?window=game-hud) rendered & handled HUD update + lock under CSP');

        // 3. Quick Translate Popup secondary window (?window=quick-popup)
        await page.goto(baseUrl + '/?window=quick-popup', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(450);
        await page.evaluate(async () => {
          await window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
            event: 'quick-translate-request',
            payload: { text: 'Ancient Dragon Shrine Gate' },
          });
        });
        await page.waitForFunction(
          () => document.body.innerText.includes('Brama Starożytnej Świątyni Smoka'),
          null,
          { timeout: 6000 }
        );
        steps.push('PASS: QuickPopupWindow (?window=quick-popup) translated event payload under CSP');

        // 4. Dictation Overlay secondary window (?window=dictation-overlay)
        await page.goto(baseUrl + '/?window=dictation-overlay', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(350);

        await page.evaluate(async () => {
          await window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
            event: 'dictation-overlay-state',
            payload: { phase: 'arming', label: null, notice_code: null },
          });
        });
        await page.locator('[role="status"]').waitFor({ state: 'visible', timeout: 5000 });

        await page.evaluate(async () => {
          await window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
            event: 'native-recording-ready',
            payload: {},
          });
          await window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
            event: 'native-stt-stream-text',
            payload: { text: 'Live dictation preview text' },
          });
        });
        await page.waitForFunction(
          () => (document.querySelector('[role="status"]')?.textContent || '').includes('Live dictation preview text'),
          null,
          { timeout: 5000 }
        );

        await page.evaluate(async () => {
          await window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
            event: 'dictation-overlay-state',
            payload: { phase: 'error', label: null, notice_code: 'transcription_failed' },
          });
        });
        await page.locator('[role="alert"]').waitFor({ state: 'visible', timeout: 5000 });
        await page.locator('[role="alert"] button').click();
        steps.push('PASS: DictationOverlayWindow (?window=dictation-overlay) arming/streaming/error verified under CSP');
      `;
    },
  };
}
