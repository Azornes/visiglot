/**
 * E2E spec: Live Runner & Advanced Labs deep workflows:
 *   - Missing benchmarks panel & include-pending Switch
 *   - Hardware telemetry strip & sample RAM/CPU metrics
 *   - Custom screenshot upload, save as regression scene, open in Inspector & delete
 *   - Lab group filter pills
 *   - Corpus direction tabs (Cross-Lang, Dictionary, Contrastive, Domain filter)
 *   - Subtitle chunk, Burst 5x, STT/TTS/Dubbing lab execution
 *   - Blind A/B Arena vote B, Skip & Reset Elo
 */

import { TINY_PNG_B64 } from '../runner.mjs';

export const spec = {
  name: 'benchmarks-labs-deep-and-liverunner',
  description: 'Live Runner telemetry, custom regression scene CRUD, lab groups, corpus modes & speech/arena',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // Stub external OCR.space & Google Translate endpoints for deterministic, rate-limit-free CI runs
      await page.route('https://api.ocr.space/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            IsErroredOnProcessing: false,
            ParsedResults: [
              {
                ParsedText: 'Press E to interact with merchant',
                TextOverlay: {
                  Lines: [
                    {
                      LineText: 'Press E to interact with merchant',
                      MinTop: 10,
                      MaxHeight: 16,
                      Words: [
                        { WordText: 'Press', Left: 4, Top: 10, Width: 40, Height: 14 },
                        { WordText: 'E', Left: 48, Top: 10, Width: 10, Height: 14 },
                      ],
                    },
                  ],
                },
              },
            ],
          }),
        });
      });
      await page.route('https://translate.googleapis.com/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([[['Nacisnij E aby porozmawiac', 'Press E', null, null, 1]]]),
        });
      });

      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await page.locator('[data-testid="benchmark-tab-runner"]').waitFor({ state: 'visible', timeout: 10000 });
      await page.locator('[data-testid="benchmark-tab-runner"]').click();

      // 1. Missing benchmarks panel & include-pending switch
      const missingPanel = page.locator('[data-testid="missing-benchmarks-panel"]');
      await missingPanel.waitFor({ state: 'visible', timeout: 8000 });
      const incPending = page.locator('[data-testid="include-pending-toggle"]');
      if ((await incPending.count()) > 0 && await incPending.first().isVisible().catch(() => false)) {
        const tag = await incPending.first().evaluate((el) => el.tagName.toLowerCase());
        const inputLoc = tag === 'input' ? incPending.first() : incPending.first().locator('input[role="switch"]');
        const labelClick = missingPanel.locator('label').filter({ has: inputLoc }).first();
        const before = await inputLoc.isChecked();
        const btnTextBefore = (await page.locator('[data-testid="fill-missing-benchmarks-btn"]').innerText()).trim();
        await labelClick.click();
        await page.waitForTimeout(120);
        const after = await inputLoc.isChecked();
        assert(after !== before, 'include-pending toggle should flip checked state');
        const btnTextAfter = (await page.locator('[data-testid="fill-missing-benchmarks-btn"]').innerText()).trim();
        assert(btnTextBefore !== btnTextAfter, 'Fill missing button count should update when including pending engines');
        await labelClick.click();
      }
      steps.push('PASS: Missing benchmarks panel & include-pending switch verified');

      // 2. Hardware telemetry strip & sample RAM/CPU
      const hwStrip = page.locator('[data-testid="hardware-telemetry-strip"]');
      await hwStrip.waitFor({ state: 'visible', timeout: 5000 });
      assert(/CPU/i.test(await hwStrip.innerText()), 'Hardware strip should display CPU info');
      await page.locator('[data-testid="sample-resource-metrics-btn"]').click();
      await page.locator('[data-testid="live-resource-telemetry"]').waitFor({ state: 'visible', timeout: 8000 });
      assert(/RAM/i.test(await page.locator('[data-testid="live-resource-telemetry"]').innerText()), 'Telemetry badge should report RAM');
      steps.push('PASS: Hardware telemetry strip & RAM/CPU sampling verified');

      // 3. Custom screenshot upload -> save as regression scene -> open in Inspector -> delete
      const fileInput = page.locator('[data-testid="custom-screenshot-file-input"]');
      const pngBuffer = Buffer.from(${JSON.stringify(TINY_PNG_B64)}, 'base64');
      await fileInput.setInputFiles({
        name: 'e2e-hud-shot.png',
        mimeType: 'image/png',
        buffer: pngBuffer,
      });
      const saveSceneBtn = page.locator('[data-testid="save-custom-scene-btn"]');
      await page.waitForFunction(() => {
        const b = document.querySelector('[data-testid="save-custom-scene-btn"]');
        return b && !b.hasAttribute('disabled');
      }, { timeout: 6000 });
      await saveSceneBtn.click();
      const customList = page.locator('[data-testid="custom-scenes-list"]');
      await customList.waitFor({ state: 'visible', timeout: 6000 });
      const openSceneBtn = customList.locator('[data-testid^="open-custom-scene-"]').first();
      await openSceneBtn.click();
      await page.locator('[data-testid="inspector-scene-select"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="benchmark-tab-runner"]').click();
      await customList.waitFor({ state: 'visible', timeout: 6000 });
      await customList.locator('[data-testid^="delete-custom-scene-"]').first().click();
      await customList.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Custom screenshot upload, regression scene save/open/delete CRUD verified');

      // 4. Expand Advanced Labs & test group filter pills
      const toggleLabs = page.locator('[data-testid="toggle-advanced-labs-btn"]');
      await toggleLabs.scrollIntoViewIfNeeded();
      await toggleLabs.click();
      const corpusBtn = page.locator('[data-testid="advanced-labs-section"] button').filter({ hasText: /Corpus, Glossary/i }).first();
      await corpusBtn.waitFor({ state: 'visible', timeout: 5000 });
      await corpusBtn.click();
      await page.locator('[data-testid="contrastive-pairs-panel"], [data-testid="corpus-dir-contrastive"]').first().waitFor({ state: 'visible', timeout: 5000 });
      // Ensure HUD section is filtered out
      assert(!(await page.locator('[data-testid="e2e-pipeline-lab"]').isVisible().catch(() => false)), 'HUD lab should be hidden under Corpus filter');

      // Corpus direction switches
      await page.locator('[data-testid="corpus-dir-cross_lang"]').click();
      await page.waitForTimeout(100);
      await page.locator('[data-testid="corpus-dir-dictionary"]').click();
      await page.waitForTimeout(100);
      await page.locator('[data-testid="corpus-dir-contrastive"]').click();
      await page.locator('[data-testid="contrastive-pairs-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      assert((await page.locator('[data-testid^="contrastive-pair-card-"]').count()) >= 2, 'Contrastive pairs panel should list pair cards');
      await page.locator('[data-testid="corpus-dir-main"]').click();
      await page.locator('[data-testid="corpus-domain-manga_ja"]').click();
      await page.locator('[data-testid="corpus-domain-all"]').click();
      const sampleSel = page.locator('[data-testid="corpus-sample-select"]');
      const sampleOpts = await sampleSel.evaluate((el) => Array.from(el.querySelectorAll('option')).map((o) => o.value));
      if (sampleOpts.length >= 2) {
        await sampleSel.selectOption(sampleOpts[1]);
      }
      steps.push('PASS: Lab group filter & Corpus directions (main/cross_lang/dictionary/contrastive) verified');

      // 5. Switch to HUD group & run stability/DPI/churn/E2E labs
      await page.locator('[data-testid="advanced-labs-section"] button').filter({ hasText: /HUD, 2-Stage Hybrid/i }).first().click();
      const e2eLab = page.locator('[data-testid="e2e-pipeline-lab"]');
      await e2eLab.waitFor({ state: 'visible', timeout: 5000 });
      assert((await page.locator('[data-testid="e2e-ocr-select"] option').count()) >= 2, 'E2E OCR select should be populated');
      assert((await page.locator('[data-testid="e2e-translator-select"] option').count()) >= 2, 'E2E translator select should be populated');
      assert((await page.locator('[data-testid="e2e-scene-select"] option').count()) >= 2, 'E2E scene select should be populated');
      await page.locator('[data-testid="run-stability-test-btn"]').click();
      await page.locator('[data-testid="stability-report-summary"]').waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('[data-testid="run-dpi-scale-btn"]').click();
      await page.locator('[data-testid="dpi-scale-report-strip"]').waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('[data-testid="run-hud-churn-btn"]').click();
      await page.locator('[data-testid="hud-churn-result"]').waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('[data-testid="run-degradation-sweep-btn"]').click();
      await page.locator('[data-testid="degradation-sweep-result"]').waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('[data-testid="run-e2e-pipeline-btn"]').click();
      await page.locator('[data-testid="e2e-pipeline-result"]').waitFor({ state: 'visible', timeout: 15000 });
      steps.push('PASS: HUD labs (stability, DPI, churn, degradation, E2E pipeline) executed cleanly');

      // 6. Switch to Subtitles & Speech group & run Chunk / Burst / STT / TTS / Dubbing
      await page.locator('[data-testid="advanced-labs-section"] button').filter({ hasText: /ASS Subtitles, STT/i }).first().click();
      await page.locator('[data-testid="run-subtitle-chunk-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="run-subtitle-chunk-btn"]').click();
      await page.locator('[data-testid="subtitle-chunk-result"]').waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('[data-testid="run-burst-stress-btn"]').click();
      await page.locator('[data-testid="burst-stress-result"]').waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('[data-testid="run-stt-benchmark-btn"]').click();
      await page.locator('[data-testid="stt-benchmark-result"]').waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('[data-testid="run-tts-benchmark-btn"]').click();
      await page.locator('[data-testid="tts-benchmark-result"]').waitFor({ state: 'visible', timeout: 15000 });
      const dubBenchBtn = page.locator('[data-testid="run-dubbing-benchmark-btn"]');
      if (await dubBenchBtn.isVisible().catch(() => false)) {
        await dubBenchBtn.click();
        await page.locator('[data-testid="dubbing-benchmark-result"]').waitFor({ state: 'visible', timeout: 15000 });
      }
      steps.push('PASS: Subtitle chunk, Burst 5x, STT, TTS & Dubbing loop labs verified');

      // 7. Regression & Arena group: vote B, Skip, Reset Elo
      await page.locator('[data-testid="advanced-labs-section"] button').filter({ hasText: /JSON Regression/i }).first().click();
      const arena = page.locator('[data-testid="blind-ab-arena"]');
      await arena.waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="blind-vote-b"]').click();
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="blind-ab-arena"]');
        return el && /\\(1\\)/.test(el.textContent || '');
      }, { timeout: 4000 });
      const skipBtn = arena.locator('button').filter({ hasText: /^Skip$/i }).first();
      await skipBtn.click();
      const resetEloBtn = arena.locator('button').filter({ hasText: /Reset Elo/i }).first();
      await resetEloBtn.click();
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="blind-ab-arena"]');
        return el && /\\(0\\)/.test(el.textContent || '');
      }, { timeout: 4000 });
      steps.push('PASS: Blind A/B Arena vote B, Skip & Reset Elo verified');
    `;
  },
};
