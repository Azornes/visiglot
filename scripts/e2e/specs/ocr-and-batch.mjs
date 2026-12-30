/**
 * E2E spec: OCR Translator, Batch/Comics OCR Studio, Game Profiles,
 * TranslatorInfoCard EN tooltip, Multi-Provider Word-Level Diff,
 * Translation Memory hit/re-translate, and Explain in AI navigation.
 */

import { TINY_PNG_B64 } from '../runner.mjs';

export const spec = {
  name: 'ocr-and-batch',
  description: 'OCR Translator, Batch Studio, Game Profiles, Multi-Diff & TM cache',
  preambleOptions: { seedHistory: true },
  buildBody() {
    return `
      const initialDir = await page.evaluate(() => document.documentElement.dir || 'ltr');
      assert(initialDir === 'ltr', 'Expected initial EN direction to be ltr, got: ' + initialDir);
      steps.push('PASS: AppShell booted and sidebar visible (dir=ltr)');

      const ocrNav = page.locator('aside button').filter({ hasText: /OCR|Translator/i }).first();
      await ocrNav.click();
      await page.waitForTimeout(350);

      // Single / Multi OCR mode toggle
      await page.locator('[data-testid="ocr-mode-multi"]').first().click();
      await page.locator('[data-testid="ocr-multi-selector-bar"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="ocr-mode-single"]').first().click();

      // Language Presets modal
      await page.locator('[data-testid="ocr-open-presets-btn"]').first().click();
      await page.locator('[data-testid="language-presets-modal-body"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="language-presets-close-btn"]').click();
      await page.locator('[data-testid="language-presets-modal-body"]').waitFor({ state: 'hidden', timeout: 5000 });

      // Batch Image / Comics OCR Studio
      await page.locator('[data-testid="ocr-open-batch-btn"]').first().click();
      await page.locator('[data-testid="batch-ocr-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="batch-download-cbz-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="batch-download-zip-btn"]').waitFor({ state: 'visible', timeout: 5000 });

      const tinyPngB64 = ${JSON.stringify(TINY_PNG_B64)};
      await page.locator('[data-testid="batch-ocr-file-input"]').setInputFiles([
        { name: 'manga_page_10.png', mimeType: 'image/png', buffer: Buffer.from(tinyPngB64, 'base64') },
        { name: 'manga_page_2.png', mimeType: 'image/png', buffer: Buffer.from(tinyPngB64 + 'AA', 'base64') },
      ]);

      await page.locator('[data-testid="batch-sort-natural-btn"]').click();
      await page.waitForTimeout(150);
      const modalTextAfterSort = await page.locator('[data-testid="batch-ocr-modal"]').innerText();
      assert(
        modalTextAfterSort.indexOf('manga_page_2.png') < modalTextAfterSort.indexOf('manga_page_10.png'),
        'Natural sort should place manga_page_2.png before manga_page_10.png'
      );

      await page.locator('[data-testid="batch-move-down-0"]').click();
      await page.waitForTimeout(150);
      const modalTextAfterMove = await page.locator('[data-testid="batch-ocr-modal"]').innerText();
      assert(
        modalTextAfterMove.indexOf('manga_page_10.png') < modalTextAfterMove.indexOf('manga_page_2.png'),
        'Manual Move Down should swap first page below second page'
      );

      await page.locator('[data-testid="batch-edit-translation-textarea"]').fill('Edited comic bubble line');
      await page.locator('[data-testid="batch-font-scale-slider"]').fill('120');
      await page.locator('[data-testid="batch-bg-opacity-slider"]').fill('80');
      await page.locator('[data-testid="batch-rerender-btn"]').click();
      await page.waitForTimeout(150);
      await page.locator('[data-testid="batch-rerender-all-btn"]').click();
      await page.waitForTimeout(150);

      await page.locator('[data-testid="batch-zoom-in-btn"]').click();
      await page.locator('[data-testid="batch-lightbox-btn"]').click();
      await page.locator('[data-testid="batch-preview-lightbox"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="batch-preview-lightbox"]').waitFor({ state: 'hidden', timeout: 5000 });
      assert(
        await page.locator('[data-testid="batch-ocr-modal"]').isVisible(),
        'Pressing Escape in Lightbox should keep Batch OCR modal open'
      );
      assert(
        await page.locator('[data-testid="batch-download-cbz-btn"]').isEnabled(),
        'CBZ export button should be enabled when batch queue has images'
      );
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="batch-ocr-modal"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Batch OCR Studio verified');

      // Drag-over overlay + Ctrl+V 2-image paste auto-preload
      await page.evaluate(() => {
        const root = document.querySelector('[data-testid="ocr-view-root"]');
        if (!root) throw new Error('Missing ocr-view-root');
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'drag_test.png', { type: 'image/png' }));
        root.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
      });
      await page.locator('[data-testid="ocr-image-drop-overlay"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.evaluate(() => {
        const root = document.querySelector('[data-testid="ocr-view-root"]');
        if (!root) throw new Error('Missing ocr-view-root');
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'drag_test.png', { type: 'image/png' }));
        root.dispatchEvent(new DragEvent('dragleave', { dataTransfer: dt, bubbles: true, cancelable: true }));
      });
      await page.locator('[data-testid="ocr-image-drop-overlay"]').waitFor({ state: 'hidden', timeout: 5000 });

      await page.evaluate((b64) => {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], 'pasted_page_1.png', { type: 'image/png' }));
        dt.items.add(new File([bytes], 'pasted_page_2.png', { type: 'image/png' }));
        window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      }, tinyPngB64);
      await page.locator('[data-testid="batch-ocr-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      const batchModalText = await page.locator('[data-testid="batch-ocr-modal"]').innerText();
      assert(
        batchModalText.includes('pasted_page_1.png') && batchModalText.includes('pasted_page_2.png'),
        'Pasting 2 images onto OCR view should open Batch OCR modal preloaded with both files'
      );
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="batch-ocr-modal"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Drag-over overlay and Ctrl+V image paste verified');

      // Game Profiles bar & Watch ROI toggle
      await page.locator('[data-testid="game-profiles-bar"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="ocr-watch-roi-toggle"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="game-profile-save-btn"]').click();
      await page.locator('[data-testid="game-profile-name-input"]').fill('E2E Custom RPG');
      await page.locator('[data-testid="game-profile-confirm-save-btn"]').click();
      await page.locator('[data-testid="game-profile-delete-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="game-profile-delete-btn"]').click();
      steps.push('PASS: Game Profiles bar (save/delete) and Watch ROI toggle verified');

      // TranslatorInfoCard EN tooltip check
      await page.locator('#ocr-translation-provider').first().click();
      const myMemoryOption = page.locator('button[data-selected]:visible').filter({ hasText: /MyMemory|DeepL/i }).first();
      await myMemoryOption.waitFor({ state: 'visible', timeout: 5000 });
      await myMemoryOption.locator('span[role="button"]').first().hover();
      const infoCard = page.locator('[role="tooltip"]').first();
      await infoCard.waitFor({ state: 'visible', timeout: 5000 });
      const infoCardText = await infoCard.innerText();
      assert(
        infoCardText.length > 25 &&
          !infoCardText.includes('Darmowy') &&
          !infoCardText.includes('języków') &&
          !infoCardText.includes('Błyskawiczny') &&
          !infoCardText.includes('Klucz API') &&
          !infoCardText.includes('Wymaga') &&
          !infoCardText.includes('Specjalizacja'),
        'TranslatorInfoCard leaked Polish text in EN mode: ' + infoCardText.slice(0, 140)
      );
      await page.keyboard.press('Escape');
      steps.push('PASS: TranslatorInfoCard localized cleanly in EN');

      // Multi-Provider Word-Level Diff + strict baseline switching + Quick Glossary
      await page.locator('[data-testid="ocr-input-mode-text"]').first().click();
      const ocrTextarea = page.locator('[data-testid="ocr-source-textarea"]').first();
      await ocrTextarea.fill('Ancient Dragon Shrine Gate');
      await page.locator('[data-testid="ocr-translation-mode-multi"]').first().click();
      await page.locator('[data-testid="multi-translator-selector-bar"]').waitFor({ state: 'visible', timeout: 5000 });
      const tartuChip = page.locator('[data-testid="multi-trans-chip-dynamic:tartunlp"]').first();
      await tartuChip.waitFor({ state: 'visible', timeout: 5000 });
      if ((await tartuChip.getAttribute('aria-pressed')) !== 'true') {
        await tartuChip.click();
      }
      await page.locator('[data-testid="ocr-translate-text-btn"]').first().click();

      await page.locator('[data-testid="multi-diff-toggle"]').first().click();
      const simBadges = page.locator('[data-testid^="multi-similarity-"]');
      await simBadges.first().waitFor({ state: 'visible', timeout: 5000 });
      assert((await simBadges.first().innerText()).includes('%'), 'Similarity badge should include %');
      assert((await page.locator('mark[data-diff="changed"]').count()) >= 1, 'Expected highlighted word diff');

      const setBaseBtn = page.locator('[data-testid^="multi-set-baseline-"]').first();
      await setBaseBtn.waitFor({ state: 'visible', timeout: 5000 });
      await setBaseBtn.click();

      await page.locator('[data-testid="ocr-add-glossary-btn"]').first().click();
      await page.locator('[data-testid="quick-glossary-form"]').waitFor({ state: 'visible', timeout: 5000 });
      const ocrGlossSrc = await page.locator('[data-testid="quick-glossary-source-input"]').inputValue();
      assert(ocrGlossSrc.includes('Ancient Dragon Shrine Gate'), 'Expected pre-filled OCR glossary source');
      await page.locator('[data-testid="quick-glossary-save-btn"]').click();
      await page.locator('[data-testid="quick-glossary-form"]').waitFor({ state: 'hidden', timeout: 5000 });

      // Single mode TM cache hit & force re-translate
      await page.locator('[data-testid="ocr-translation-mode-single"]').first().click();
      await ocrTextarea.fill('Eternal Starlight Blade');
      await page.locator('[data-testid="ocr-translate-now-btn"]').click();
      await page.waitForTimeout(700);
      await page.locator('[data-testid="ocr-translate-now-btn"]').click();
      const tmBadge = page.locator('[data-testid="ocr-tm-hit-badge"]').first();
      await tmBadge.waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="ocr-force-retranslate-btn"]').first().click();
      await tmBadge.waitFor({ state: 'hidden', timeout: 6000 });
      steps.push('PASS: Multi-Diff, baseline switch, Quick Glossary & TM cache hit verified');

      // Explain in AI -> navigates to Chat with contextual prompt
      await page.locator('[data-testid="ocr-explain-ai-btn"]').first().click();
      await page.locator('[data-testid="chat-threads-sidebar"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForTimeout(300);
      const explainStreamText = await page.locator('[data-testid="chat-messages-list"]').innerText();
      assert(explainStreamText.includes('Eternal Starlight Blade'), 'Explain in AI should submit source phrase');
      steps.push('PASS: Explain in AI navigated to Chat with phrase');

      // EN i18n check on OCR view
      await ocrNav.click();
      await page.locator('[data-testid="ocr-input-mode-screen"]').first().click();
      const ocrMainText = await page.locator('main').innerText();
      assert(
        !ocrMainText.includes('Gotowy do pracy') &&
          !ocrMainText.includes('Przechwyć ekran') &&
          !ocrMainText.includes('Szybki endpoint webowy') &&
          !ocrMainText.includes('Szybki i darmowy endpoint') &&
          !ocrMainText.includes('Chiński → PL'),
        'OCR view leaked Polish labels in EN locale'
      );
      steps.push('PASS: OCR EN i18n clean');
    `;
  },
};
