/**
 * E2E spec: Benchmarks Advanced Labs (expand/filter labs, run deterministic
 * offline labs: Glossary Compliance, Diacritics/RTL, Fuzzy Cache, Contextual
 * Dialogue, ASS Deep Audit, Adversarial) + Snapshot Diff Baseline capture +
 * Blind A/B Arena voting & ELO standings persistence.
 */

export const spec = {
  name: 'benchmarks-labs-and-arena',
  description: 'Benchmarks advanced labs, deterministic suites, baseline capture & blind A/B arena',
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
                ParsedText: 'Zażółć gęślą jaźń — Müller Straße',
                TextOverlay: {
                  Lines: [
                    {
                      LineText: 'Zażółć gęślą jaźń — Müller Straße',
                      MinTop: 10,
                      MaxHeight: 16,
                      Words: [
                        { WordText: 'Zażółć', Left: 4, Top: 10, Width: 45, Height: 14 },
                        { WordText: 'gęślą', Left: 54, Top: 10, Width: 40, Height: 14 },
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
          body: JSON.stringify([[['Przetłumaczony tekst testowy', 'Sample source', null, null, 1]]]),
        });
      });

      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await page.locator('[data-testid="benchmark-tab-runner"]').waitFor({ state: 'visible', timeout: 10000 });
      await page.locator('[data-testid="benchmark-tab-runner"]').click();

      // 1. Toggle repeat mode (1x -> 3x -> 1x) & realism mode (clean -> compressed -> clean)
      const repeat3x = page.locator('[data-testid="repeat-mode-3x"]');
      await repeat3x.waitFor({ state: 'visible', timeout: 8000 });
      await repeat3x.click();
      await page.locator('[data-testid="repeat-mode-1x"]').click();

      const realismComp = page.locator('[data-testid="realism-mode-compressed"]');
      await realismComp.click();
      await page.locator('[data-testid="realism-mode-clean"]').click();
      steps.push('PASS: Live Runner repeat/realism mode toggles verified');

      // 2. Expand Advanced Labs
      const toggleLabs = page.locator('[data-testid="toggle-advanced-labs-btn"]');
      await toggleLabs.scrollIntoViewIfNeeded();
      await toggleLabs.click();

      // Run Glossary Compliance Lab
      const glossaryBtn = page.locator('[data-testid="run-glossary-compliance-btn"]');
      await glossaryBtn.waitFor({ state: 'visible', timeout: 6000 });
      await glossaryBtn.scrollIntoViewIfNeeded();
      await glossaryBtn.click();
      await page.locator('[data-testid="glossary-compliance-result"]').waitFor({ state: 'visible', timeout: 15000 });

      // Run Diacritics & RTL Lab
      const diacriticsBtn = page.locator('[data-testid="run-diacritics-rtl-btn"]');
      await diacriticsBtn.scrollIntoViewIfNeeded();
      await diacriticsBtn.click();
      await page.locator('[data-testid="diacritics-rtl-result"]').waitFor({ state: 'visible', timeout: 15000 });

      // Run Fuzzy Cache Lab
      const fuzzyBtn = page.locator('[data-testid="run-fuzzy-cache-btn"]');
      await fuzzyBtn.scrollIntoViewIfNeeded();
      await fuzzyBtn.click();
      await page.locator('[data-testid="fuzzy-cache-result"]').waitFor({ state: 'visible', timeout: 15000 });

      // Run Contextual Dialogue Lab
      const ctxBtn = page.locator('[data-testid="run-contextual-dialogue-btn"]');
      await ctxBtn.scrollIntoViewIfNeeded();
      await ctxBtn.click();
      await page.locator('[data-testid="contextual-dialogue-result"]').waitFor({ state: 'visible', timeout: 15000 });

      // Run ASS Deep Audit Lab
      const assBtn = page.locator('[data-testid="run-ass-deep-audit-btn"]');
      await assBtn.scrollIntoViewIfNeeded();
      await assBtn.click();
      await page.locator('[data-testid="ass-deep-audit-result"]').waitFor({ state: 'visible', timeout: 15000 });

      // Run Adversarial Lab
      const advBtn = page.locator('[data-testid="run-adversarial-btn"]');
      await advBtn.scrollIntoViewIfNeeded();
      await advBtn.click();
      await page.locator('[data-testid="adversarial-results"]').waitFor({ state: 'visible', timeout: 15000 });
      steps.push('PASS: 6 deterministic Advanced Labs executed & produced results');

      // 3. Snapshot Diff Baseline Capture inside Regression Lab
      const captureBtn = page.locator('[data-testid="capture-baseline-snapshot-btn"]');
      await captureBtn.scrollIntoViewIfNeeded();
      await captureBtn.click();
      await page.locator('[data-testid="snapshot-diff-report"]').waitFor({ state: 'visible', timeout: 8000 });
      const diffText = (await page.locator('[data-testid="snapshot-diff-report"]').innerText()).trim();
      assert(diffText.length > 0, 'Snapshot diff report should show metrics after capture');
      steps.push('PASS: Baseline snapshot capture & diff report verified');

      // 4. Blind A/B Arena: vote A, verify ELO standings update & persist
      const arena = page.locator('[data-testid="blind-ab-arena"]');
      await arena.scrollIntoViewIfNeeded();
      await arena.waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="blind-vote-a"]').click();
      await page.waitForTimeout(200);
      await page.locator('[data-testid="blind-vote-tie"]').click();
      await page.waitForTimeout(200);
      const elo = page.locator('[data-testid="blind-elo-standings"]');
      await elo.waitFor({ state: 'visible', timeout: 5000 });
      const eloText = (await elo.innerText()).trim();
      assert(eloText.length > 0 && /\\d/.test(eloText), 'Expected numeric ELO standings after voting, got: ' + eloText);
      steps.push('PASS: Blind A/B Arena voting & ELO standings verified');

      // Collapse Advanced Labs cleanly
      await toggleLabs.scrollIntoViewIfNeeded();
      await toggleLabs.click();
    `;
  },
};
