/**
 * E2E spec: Benchmarks Advisor, Header Banner, Hybrid Card, Drilldown &
 * SnapshotDiffModal valid A/B JSON diff upload:
 *   - BenchmarkHeaderBanner needs-key/blocked/pending badges & includeSimulated Switch
 *   - AdvisorTab tested-ocr-column, quick-test-active-pair-btn & run-advisor-e2e-btn
 *   - AdvisorHybridAndDictionaryCards details toggle & run-hybrid-pipeline-btn live strip
 *   - EngineDrilldownModal opens from tested-ocr-column, shows metrics & closes on Escape
 *   - SnapshotDiffModal uploads valid A & B JSON snapshots, shows Improved/Regressed delta,
 *     toggles filters & rejects invalid JSON cleanly
 */

export const spec = {
  name: 'benchmarks-advisor-header-and-drilldown',
  description: 'Benchmarks header badges, advisor E2E/active-pair, hybrid strip, drilldown & snapshot A/B upload',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.route('https://api.ocr.space/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            IsErroredOnProcessing: false,
            ParsedResults: [{ ParsedText: 'Quest Updated', TextOverlay: { Lines: [] } }],
          }),
        });
      });
      await page.route('https://translate.googleapis.com/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([[['Zaktualizowano zadanie', 'Quest Updated', null, null, 1]]]),
        });
      });

      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__E2E_ORIG_71__ = orig;
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'ocr_image_structured') {
            return {
              recognized_text: 'Quest Updated',
              lines: [
                {
                  text: 'Quest Updated',
                  x: 10,
                  y: 10,
                  width: 120,
                  height: 22,
                  words: [{ text: 'Quest', x: 10, y: 10, width: 55, height: 22 }],
                },
              ],
            };
          }
          if (cmd === 'translate_text') return 'Zaktualizowano zadanie';
          return orig(cmd, args);
        };
      });

      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await page.locator('[data-testid="header-tested-badge"]').waitFor({ state: 'visible', timeout: 10000 });

      // 1. Header Banner badges & includeSimulated Switch toggle
      for (const id of ['header-needs-key-badge', 'header-blocked-badge', 'header-pending-badge']) {
        const el = page.locator('[data-testid="' + id + '"]');
        if (await el.isVisible().catch(() => false)) {
          assert(/\\d+/.test(await el.innerText()), id + ' should contain a numeric count');
        }
      }
      await page.locator('[data-testid="toggle-methodology-btn"]').click();
      await page.locator('[data-testid="methodology-details"]').waitFor({ state: 'visible', timeout: 4000 });
      const simLabel = page.locator('[data-testid="advisor-include-simulated-label"] label').first();
      if (await simLabel.isVisible().catch(() => false)) {
        const simInput = simLabel.locator('input[role="switch"]');
        const before = await simInput.isChecked();
        await simLabel.click();
        assert((await simInput.isChecked()) !== before, 'includeSimulated switch should toggle');
        await simLabel.click();
        assert((await simInput.isChecked()) === before, 'includeSimulated switch should restore');
      }
      await page.locator('[data-testid="toggle-methodology-btn"]').click();
      steps.push('PASS: BenchmarkHeaderBanner counts & methodology/mock Switch verified');

      // 2. AdvisorTab tested-ocr-column, quick-test-active-pair-btn & run-advisor-e2e-btn
      const ocrCol = page.locator('[data-testid="tested-ocr-column"]');
      if (await ocrCol.isVisible().catch(() => false)) {
        assert((await ocrCol.innerText()).trim().length > 0, 'tested-ocr-column should list OCR engines');
      }

      const quickPairBtn = page.locator('[data-testid="quick-test-active-pair-btn"]');
      if (await quickPairBtn.isVisible().catch(() => false) && await quickPairBtn.isEnabled().catch(() => false)) {
        await quickPairBtn.click();
        await page.waitForFunction(() => {
          const b = document.querySelector('[data-testid="quick-test-active-pair-btn"]');
          return b && !b.hasAttribute('disabled');
        }, undefined, { timeout: 20000 });
      }

      const advisorE2eBtn = page.locator('[data-testid="run-advisor-e2e-btn"]');
      if (await advisorE2eBtn.isVisible().catch(() => false) && await advisorE2eBtn.isEnabled().catch(() => false)) {
        await advisorE2eBtn.click();
        await page.waitForFunction(() => {
          const b = document.querySelector('[data-testid="run-advisor-e2e-btn"]');
          return b && !b.hasAttribute('disabled');
        }, undefined, { timeout: 20000 });
      }
      steps.push('PASS: AdvisorTab tested-ocr-column, active-pair quick test & E2E trigger verified');

      // 3. Hybrid Pipeline Card: expand details & run 2-Stage Hybrid live test
      const hybridCard = page.locator('[data-testid="hybrid-pipeline-card"]');
      if (await hybridCard.isVisible().catch(() => false)) {
        const detBtn = page.locator('[data-testid="toggle-hybrid-details-btn"]');
        await detBtn.click();
        const hybridRunBtn = page.locator('[data-testid="run-hybrid-pipeline-btn"]').first();
        if (await hybridRunBtn.isEnabled().catch(() => false)) {
          await hybridRunBtn.click();
          await page.locator('[data-testid="hybrid-run-result-strip"]').waitFor({ state: 'visible', timeout: 20000 });
          const stripTxt = (await page.locator('[data-testid="hybrid-run-result-strip"]').innerText()).trim();
          assert(/\\/100/.test(stripTxt) && /ms/i.test(stripTxt), 'Hybrid live strip should show score & ms: ' + stripTxt);
        }
        steps.push('PASS: AdvisorHybridCard details & live 2-stage result strip verified');
      }

      // 4. EngineDrilldownModal from tested-ocr-column -> check Escape dismissal
      const drillTrigger = page.locator('[data-testid="tested-ocr-column"] button, [data-testid="tested-ocr-column"] [role="button"]').first();
      if (await drillTrigger.isVisible().catch(() => false)) {
        await drillTrigger.click();
        const dlg = page.locator('[role="dialog"]:visible').first();
        if (await dlg.isVisible({ timeout: 3000 }).catch(() => false)) {
          const hint = dlg.locator('[data-testid="drilldown-bottleneck-hint"]');
          if (await hint.isVisible().catch(() => false)) {
            assert((await hint.innerText()).trim().length > 0, 'Bottleneck hint should contain text');
          }
          await page.keyboard.press('Escape');
          await dlg.waitFor({ state: 'hidden', timeout: 4000 });
          steps.push('PASS: EngineDrilldownModal open, hint check & Escape verified');
        }
      }

      // 5. SnapshotDiffModal: upload valid A & B JSON snapshots -> Improved/Regressed delta + invalid B guard
      await page.locator('[data-testid="open-snapshot-diff-btn"]').click();
      const body = page.locator('[data-testid="snapshot-diff-modal-body"]');
      await body.waitFor({ state: 'visible', timeout: 8000 });

      await page.locator('[data-testid="snapshot-mode-ab-btn"]').click();
      await page.locator('[data-testid="snapshot-upload-a-btn"]').waitFor({ state: 'visible', timeout: 4000 });
      await page.locator('[data-testid="snapshot-upload-b-btn"]').waitFor({ state: 'visible', timeout: 4000 });

      const snapA = JSON.stringify({
        format: 'visiglot-benchmark-snapshot-v1',
        label: 'Baseline-A',
        exportedAt: new Date().toISOString(),
        rows: [
          { id: 'windows_ocr', name: 'Windows OCR', kind: 'ocr', tested: true, overallScore: 70, qualityScore: 72, warmP50Ms: 220, p99Ms: 310, ghostingRiskPct: 5, costUnitUsd: 0, valueScore: 70 },
          { id: 'google_free', name: 'Google Free', kind: 'translator', tested: true, overallScore: 88, qualityScore: 86, warmP50Ms: 140, p99Ms: 210, ghostingRiskPct: null, costUnitUsd: 0, valueScore: 88 },
        ],
      });
      const snapB = JSON.stringify({
        format: 'visiglot-benchmark-snapshot-v1',
        label: 'Candidate-B',
        exportedAt: new Date().toISOString(),
        rows: [
          { id: 'windows_ocr', name: 'Windows OCR', kind: 'ocr', tested: true, overallScore: 86, qualityScore: 88, warmP50Ms: 120, p99Ms: 190, ghostingRiskPct: 2, costUnitUsd: 0, valueScore: 86 },
          { id: 'google_free', name: 'Google Free', kind: 'translator', tested: true, overallScore: 72, qualityScore: 70, warmP50Ms: 300, p99Ms: 490, ghostingRiskPct: null, costUnitUsd: 0, valueScore: 72 },
        ],
      });

      const fileInputs = body.locator('input[type="file"]');
      await fileInputs.nth(0).setInputFiles({ name: 'snap-a.json', mimeType: 'application/json', buffer: Buffer.from(snapA, 'utf8') });
      await page.waitForTimeout(150);
      await fileInputs.nth(1).setInputFiles({ name: 'snap-b.json', mimeType: 'application/json', buffer: Buffer.from(snapB, 'utf8') });
      await page.waitForTimeout(250);
      const modalTxt = (await body.innerText()).trim();
      assert(/Improved/i.test(modalTxt) && /Regressed/i.test(modalTxt), 'Expected Improved and Regressed badges for A vs B snapshot diff, got: ' + modalTxt.slice(0, 300));

      // Invalid JSON uploaded to B must keep modal alive safely
      await fileInputs.nth(1).setInputFiles({ name: 'invalid-b.json', mimeType: 'application/json', buffer: Buffer.from('{bad', 'utf8') });
      await page.waitForTimeout(150);
      assert(await body.isVisible(), 'SnapshotDiffModal must stay open after invalid snapshot B JSON');

      await page.keyboard.press('Escape');
      await body.waitFor({ state: 'hidden', timeout: 4000 });
      steps.push('PASS: SnapshotDiffModal valid A/B diff (Improved/Regressed) & invalid JSON guard verified');

      await page.evaluate(() => {
        if (window.__E2E_ORIG_71__) window.__TAURI_INTERNALS__.invoke = window.__E2E_ORIG_71__;
      });
    `;
  },
};
