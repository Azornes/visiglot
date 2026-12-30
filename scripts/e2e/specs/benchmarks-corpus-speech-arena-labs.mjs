/**
 * E2E spec: Benchmarks Advanced Labs — Corpus (Cross-Lang / Dictionary /
 * Contrastive / LLM Judge error banner), Subtitles/Speech engine selectors &
 * Regression Arena (baseline snapshot upload, resource telemetry refresh,
 * pairwise A/B <-> B/A swap LLM Judge position-bias detection).
 */

export const spec = {
  name: 'benchmarks-corpus-speech-arena-labs',
  description: 'Corpus extended/contrastive/judge-error, Speech/dialogue selectors & Pairwise swap bias judge',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.route('https://translate.googleapis.com/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([[['Translated output test', 'source', null, null, 1]]]),
        });
      });

      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_ORIG_69__ = orig;
        window.__E2E_JUDGE_MODE__ = 'fail';
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'evaluate_llm_judge') {
            if (window.__E2E_JUDGE_MODE__ === 'fail') {
              throw new Error('E2E LLM Judge offline');
            }
            // Return "A" for both Pass 1 (A vs B) and swapped Pass 2 (B vs A) -> triggers position-bias Tie!
            return {
              content: JSON.stringify({ winner: 'A', reason: 'E2E position-bias test' }),
              model: 'e2e-judge-model',
              durationMs: 120,
            };
          }
          if (cmd === 'translate_text') {
            return 'Przetłumaczony wynik E2E';
          }
          return orig(cmd, args);
        };
      });

      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await page.locator('[data-testid="benchmark-tab-runner"]').waitFor({ state: 'visible', timeout: 10000 });
      await page.locator('[data-testid="benchmark-tab-runner"]').click();
      await page.locator('[data-testid="toggle-advanced-labs-btn"]').scrollIntoViewIfNeeded();
      await page.locator('[data-testid="toggle-advanced-labs-btn"]').click();

      // 1. Corpus extended (Cross-Lang + Dictionary) & Contrastive suite
      const corpusBtn = page.locator('[data-testid="advanced-labs-section"] button').filter({ hasText: /Corpus, Glossary/i }).first();
      await corpusBtn.waitFor({ state: 'visible', timeout: 6000 });
      await corpusBtn.click();

      await page.locator('[data-testid="corpus-dir-cross_lang"]').click();
      const extBtn = page.locator('[data-testid="run-extended-corpus-btn"]');
      if (await extBtn.isVisible().catch(() => false)) {
        await extBtn.click();
        await page.waitForFunction(() => {
          const b = document.querySelector('[data-testid="run-extended-corpus-btn"]');
          return b && !b.hasAttribute('disabled');
        }, undefined, { timeout: 15000 });
      }
      await page.locator('[data-testid="corpus-dir-dictionary"]').click();
      if (await extBtn.isVisible().catch(() => false)) {
        await extBtn.click();
        await page.waitForFunction(() => {
          const b = document.querySelector('[data-testid="run-extended-corpus-btn"]');
          return b && !b.hasAttribute('disabled');
        }, undefined, { timeout: 15000 });
      }
      await page.locator('[data-testid="corpus-dir-contrastive"]').click();
      const contrastiveBtn = page.locator('[data-testid="run-contrastive-suite-btn"]');
      await contrastiveBtn.waitFor({ state: 'visible', timeout: 5000 });
      await contrastiveBtn.click();
      await page.waitForFunction(() => {
        const panel = document.querySelector('[data-testid="contrastive-pairs-panel"]');
        return panel && /\\d+\\/\\d+/.test(panel.textContent || '') && /PASS|FAIL/.test(panel.textContent || '');
      }, undefined, { timeout: 15000 });
      steps.push('PASS: Corpus Cross-Lang, Dictionary & Contrastive minimal-pairs suite verified');

      // 2. Main Corpus LLM Judge error banner -> Open AI/LLM Settings navigation
      await page.locator('[data-testid="corpus-dir-main"]').click();
      const firstJudgeBtn = page.locator('[data-testid^="llm-judge-btn-"]').first();
      if (await firstJudgeBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
        await firstJudgeBtn.click();
        const errBanner = page.locator('[data-testid="llm-judge-error-banner"]');
        await errBanner.waitFor({ state: 'visible', timeout: 8000 });
        assert((await errBanner.innerText()).includes('E2E LLM Judge offline'), 'Expected real judge error message in banner');
        const settingsJumpBtn = errBanner.locator('button').filter({ hasText: /Settings/i }).first();
        if (await settingsJumpBtn.isVisible().catch(() => false)) {
          await settingsJumpBtn.click();
          await page.locator('main button.chatgpt-nav-item:visible').first().waitFor({ state: 'visible', timeout: 6000 });
          await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
          await page.locator('[data-testid="benchmark-tab-runner"]').click();
        }
        steps.push('PASS: LLM Judge error banner & Open AI/LLM Settings jump verified');
      }

      // 3. Subtitles & Speech Lab selectors
      const subBtn = page.locator('[data-testid="advanced-labs-section"] button').filter({ hasText: /ASS Subtitles, STT/i }).first();
      await subBtn.click();
      const dlgSel = page.locator('[data-testid="dialogue-pack-select"]');
      await dlgSel.waitFor({ state: 'visible', timeout: 5000 });
      const dlgOpts = await dlgSel.evaluate((el) => Array.from(el.querySelectorAll('option')).map((o) => o.value));
      if (dlgOpts.length >= 2) await dlgSel.selectOption(dlgOpts[1]);
      await page.locator('[data-testid="run-contextual-dialogue-btn"]').click();
      await page.locator('[data-testid="contextual-dialogue-result"]').waitFor({ state: 'visible', timeout: 15000 });

      const sttSel = page.locator('[data-testid="stt-engine-select"]');
      await sttSel.selectOption('qwen3-asr');
      await page.locator('[data-testid="run-stt-benchmark-btn"]').click();
      await page.locator('[data-testid="stt-benchmark-result"]').waitFor({ state: 'visible', timeout: 15000 });

      const ttsSel = page.locator('[data-testid="tts-engine-select"]');
      await ttsSel.selectOption('edge_tts');
      await page.locator('[data-testid="run-tts-benchmark-btn"]').click();
      await page.locator('[data-testid="tts-benchmark-result"]').waitFor({ state: 'visible', timeout: 15000 });
      steps.push('PASS: Dialogue pack, STT (qwen3-asr) & TTS (edge_tts) lab selectors verified');

      // 4. Regression & Arena Lab: corrupt baseline JSON upload, resource telemetry refresh, pairwise A/B <-> B/A bias detection
      const regBtn = page.locator('[data-testid="advanced-labs-section"] button').filter({ hasText: /JSON Regression/i }).first();
      await regBtn.click();
      const uploadInput = page.locator('[data-testid="upload-baseline-snapshot-input"]');
      await uploadInput.waitFor({ state: 'attached', timeout: 5000 });
      await uploadInput.setInputFiles({
        name: 'bad-baseline.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{broken json', 'utf8'),
      });
      await page.waitForTimeout(200);
      assert(await page.locator('[data-testid="snapshot-diff-lab"]').isVisible(), 'Snapshot lab must remain usable after bad JSON upload');

      const telemetryLab = page.locator('[data-testid="resource-telemetry-lab"]');
      await telemetryLab.locator('button').filter({ hasText: /Refresh Telemetry/i }).first().click();
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="resource-telemetry-lab"]');
        return el && /MB/i.test(el.textContent || '') && /ms/i.test(el.textContent || '');
      }, undefined, { timeout: 8000 });

      // Pairwise swap judge with forced position bias (both passes return A -> Tie!)
      await page.evaluate(() => { window.__E2E_JUDGE_MODE__ = 'bias'; });
      const swapBtn = page.locator('[data-testid="run-pairwise-swap-judge-btn"]');
      await swapBtn.waitFor({ state: 'visible', timeout: 5000 });
      await swapBtn.click();
      const swapRes = page.locator('[data-testid="pairwise-swap-judge-result"]');
      await swapRes.waitFor({ state: 'visible', timeout: 10000 });
      const swapTxt = (await swapRes.innerText()).trim();
      assert(/Pass 1:/i.test(swapTxt) && /Pass 2/i.test(swapTxt) && /Tie/i.test(swapTxt), 'Expected pairwise swap position-bias Tie verdict, got: ' + swapTxt);
      steps.push('PASS: Corrupt baseline guard, RAM/CPU telemetry card & Pairwise A/B<->B/A bias detection verified');

      await page.evaluate(() => {
        if (window.__E2E_ORIG_69__) window.__TAURI_INTERNALS__.invoke = window.__E2E_ORIG_69__;
      });
    `;
  },
};
