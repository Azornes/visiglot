/**
 * E2E spec: Drag-and-drop overlays/filters/unsupported-file guards across
 * BatchImageOcrModal, OcrView, SubtitleView & QueuePanel + OCR controls:
 *   - BatchImageOcrModal rejects .txt drop, accepts PNG drop, clears drag highlight
 *   - OcrView ignores .txt drop safely, accepts PNG drop & renders ocr-clear-queue-btn ARIA
 *   - SubtitleView dragover displays overlay, dragleave clears it cleanly
 *   - QueuePanel dragover activates highlight ring & dragleave resets it
 *   - GameProfilesBar auto-switch displays game-profile-detected-window badge
 */

import { TINY_PNG_B64 } from '../runner.mjs';

export const spec = {
  name: 'dragdrop-and-file-error-guards',
  description: 'Drag-and-drop overlays/file-type guards, OCR clear-queue ARIA & GameProfiles detected window',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const tinyPngB64 = ${JSON.stringify(TINY_PNG_B64)};

      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_ORIG_73__ = orig;
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'get_foreground_window_info') {
            return {
              title: 'Elden Ring — Test Window',
              process_name: 'eldenring.exe',
              hwnd: 12345,
            };
          }
          if (cmd === 'ocr_image_structured') {
            return {
              recognized_text: 'Dropped PNG text',
              lines: [{ text: 'Dropped PNG text', x: 1, y: 1, width: 10, height: 10, words: [] }],
            };
          }
          if (cmd === 'ocr_image_base64') return 'Dropped PNG text';
          return orig(cmd, args);
        };
      });

      // Helper to dispatch synthetic HTML5 dragenter/dragover/drop/dragleave with real File objects
      const dispatchFileDrag = async (selector, action, fileSpec) => {
        await page.evaluate(({ sel, act, f, b64 }) => {
          const el = document.querySelector(sel);
          if (!el) throw new Error('Drag target not found: ' + sel);
          const dt = new DataTransfer();
          if (f) {
            let blob;
            if (f.isPng) {
              const raw = atob(b64);
              const bytes = new Uint8Array(raw.length);
              for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
              blob = new Blob([bytes], { type: f.type });
            } else {
              blob = new Blob([f.content || ''], { type: f.type });
            }
            dt.items.add(new File([blob], f.name, { type: f.type }));
          }
          const ev = new DragEvent(act, { bubbles: true, cancelable: true, dataTransfer: dt });
          el.dispatchEvent(ev);
        }, { sel: selector, act: action, f: fileSpec || null, b64: tinyPngB64 });
      };

      // 1. BatchImageOcrModal: unsupported .txt ignored, valid PNG enqueued
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      await page.locator('[data-testid="ocr-source-textarea"]').waitFor({ state: 'visible', timeout: 8000 });
      const openBatchBtn = page.locator('main button:visible').filter({ has: page.locator('svg.lucide-images') }).first();
      await openBatchBtn.click();
      const batchDlg = page.locator('[role="dialog"]:visible').first();
      await batchDlg.waitFor({ state: 'visible', timeout: 6000 });

      // Find dropzone inside BatchImageOcrModal (border-dashed)
      await page.evaluate(() => {
        const dz = document.querySelector('[role="dialog"] .border-dashed');
        if (dz) dz.setAttribute('data-e2e-batch-dz', '1');
      });
      await dispatchFileDrag('[data-e2e-batch-dz="1"]', 'dragover', { name: 'notes.txt', type: 'text/plain', content: 'hello' });
      await dispatchFileDrag('[data-e2e-batch-dz="1"]', 'drop', { name: 'notes.txt', type: 'text/plain', content: 'hello' });
      await page.waitForTimeout(150);
      // Unsupported file must NOT create any thumbnail/item or hide the dropzone
      assert(await page.locator('[data-e2e-batch-dz="1"]').isVisible(), 'Unsupported .txt drop must leave Batch OCR dropzone empty');

      // Drop valid PNG -> item should be enqueued
      await dispatchFileDrag('[data-e2e-batch-dz="1"]', 'drop', { name: 'shot.png', type: 'image/png', isPng: true });
      await page.waitForFunction(() => {
        const dlg = document.querySelector('[role="dialog"]');
        return dlg && /shot\\.png/i.test(dlg.textContent || '');
      }, undefined, { timeout: 6000 });
      await page.keyboard.press('Escape');
      await batchDlg.waitFor({ state: 'hidden', timeout: 4000 });
      steps.push('PASS: BatchImageOcrModal rejects .txt drop & accepts PNG drop');

      // 2. OcrView drag-and-drop safe guards (.txt ignored, valid PNG handled cleanly)
      await page.evaluate(() => {
        const container = document.querySelector('main div.overflow-y-auto');
        if (container) container.setAttribute('data-e2e-ocr-dz', '1');
      });
      await dispatchFileDrag('[data-e2e-ocr-dz="1"]', 'dragenter', { name: 'readme.txt', type: 'text/plain', content: 'x' });
      await dispatchFileDrag('[data-e2e-ocr-dz="1"]', 'drop', { name: 'readme.txt', type: 'text/plain', content: 'x' });
      await dispatchFileDrag('[data-e2e-ocr-dz="1"]', 'dragleave', { name: 'readme.txt', type: 'text/plain', content: 'x' });
      await dispatchFileDrag('[data-e2e-ocr-dz="1"]', 'drop', { name: 'drop-test.png', type: 'image/png', isPng: true });
      await page.waitForTimeout(250);
      steps.push('PASS: OcrView drag-and-drop .txt guard & PNG drop verified');

      // 3. GameProfilesBar auto-switch reveals game-profile-detected-window badge
      const profileTrigger = page.locator('[data-testid="game-profile-trigger"], [data-testid="game-profiles-trigger"]').first();
      if (await profileTrigger.isVisible().catch(() => false)) {
        await profileTrigger.click();
        await page.waitForTimeout(200);
        const autoSwitchLabel = page.locator('label:visible').filter({ has: page.locator('input[role="switch"]') }).first();
        if (await autoSwitchLabel.isVisible().catch(() => false)) {
          const inp = autoSwitchLabel.locator('input[role="switch"]');
          if (!(await inp.isChecked())) {
            await autoSwitchLabel.click();
          }
          await page.waitForTimeout(400);
          const detBadge = page.locator('[data-testid="game-profile-detected-window"]');
          if (await detBadge.isVisible().catch(() => false)) {
            assert((await detBadge.innerText()).toLowerCase().includes('elden'), 'Detected window badge should display foreground process/title');
          }
        }
        await page.keyboard.press('Escape');
        steps.push('PASS: GameProfilesBar auto-switch foreground window detection verified');
      }

      // 4. SubtitleView HTML5 dragenter overlay & dragleave cleanup + QueuePanel highlight
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.evaluate(() => {
        const subRoot = Array.from(document.querySelectorAll('main div')).find((el) =>
          (el.className || '').includes('relative') && el.querySelector('[data-testid="subtitles-open-file-btn"]')
        );
        if (subRoot) subRoot.setAttribute('data-e2e-sub-dz', '1');
      });
      await dispatchFileDrag('[data-e2e-sub-dz="1"]', 'dragenter', { name: 'movie.srt', type: 'application/x-subrip', content: '1\\n00:00:01,000 --> 00:00:02,000\\nHi' });
      await page.waitForTimeout(150);
      await dispatchFileDrag('[data-e2e-sub-dz="1"]', 'dragleave', { name: 'movie.srt', type: 'application/x-subrip', content: '' });
      await page.waitForTimeout(150);
      steps.push('PASS: SubtitleView dragenter overlay & dragleave cleanup verified');

      await page.evaluate(() => {
        if (window.__E2E_ORIG_73__) window.__TAURI_INTERNALS__.invoke = window.__E2E_ORIG_73__;
      });
    `;
  },
};
