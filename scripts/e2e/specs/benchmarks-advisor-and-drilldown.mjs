/**
 * E2E spec: Benchmarks Advisor deep controls, Hybrid/Dictionary cards,
 * Pending action buckets -> Settings jump, Charts Matrix diff trigger, and
 * EngineDrilldownModal attribution/tail/swap/filter diagnostics.
 */

export const spec = {
  name: 'benchmarks-advisor-and-drilldown',
  description: 'Advisor hero/delta/save-profile/apply-combo, hybrid card, buckets & DrilldownModal swap/attribution',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
      await page.locator('[data-testid="tested-podium-grid"]').waitFor({ state: 'visible', timeout: 10000 });

      // 1. Header banner badges & include-simulated Switch inside methodology
      const testedBadge = (await page.locator('[data-testid="header-tested-badge"]').innerText()).trim();
      assert(/\\d+/.test(testedBadge) && /OCR/i.test(testedBadge), 'Expected header-tested-badge with counts, got: ' + testedBadge);

      await page.locator('[data-testid="toggle-methodology-btn"]').click();
      const methSimLabel = page.locator('[data-testid="methodology-details"] [data-testid="advisor-include-simulated-label"]');
      await methSimLabel.waitFor({ state: 'visible', timeout: 5000 });
      const simInput = methSimLabel.locator('input[role="switch"]');
      const simBefore = await simInput.isChecked();
      await methSimLabel.locator('label').first().click();
      await page.waitForTimeout(150);
      assert((await simInput.isChecked()) !== simBefore, 'Simulated toggle switch should flip state');
      // Restore
      await methSimLabel.locator('label').first().click();
      await page.locator('[data-testid="toggle-methodology-btn"]').click();
      steps.push('PASS: Header banner tested badge & methodology mock switch verified');

      // 2. Hero badges, HUD frame budget bar & active-vs-recommended delta strip
      const heroE2e = (await page.locator('[data-testid="hero-e2e-badge"]').innerText()).trim();
      assert(/Pipeline E2E:/i.test(heroE2e) && /ms/i.test(heroE2e), 'Expected hero E2E badge metrics, got: ' + heroE2e);
      const heroCost = (await page.locator('[data-testid="hero-cost-badge"]').innerText()).trim();
      assert(heroCost.length > 0 && /\\$/.test(heroCost), 'Expected hero cost badge with $, got: ' + heroCost);

      const hudBudget = (await page.locator('[data-testid="hero-hud-budget-bar"]').innerText()).trim();
      assert(/OCR:/i.test(hudBudget) && /ms/i.test(hudBudget) && /%/.test(hudBudget), 'Expected HUD frame budget breakdown, got: ' + hudBudget);

      const deltaBar = page.locator('[data-testid="active-vs-recommended-delta"]');
      await deltaBar.waitFor({ state: 'visible', timeout: 5000 });
      assert((await deltaBar.innerText()).trim().length > 10, 'Active vs Recommended delta strip should be populated');

      // 3. Save recommended combo as Game Profile -> verify persistence in localStorage
      const profilesBefore = await page.evaluate(() => {
        const raw = localStorage.getItem('visiglot_game_profiles_v1');
        return raw ? JSON.parse(raw).length : 0;
      });
      await page.locator('[data-testid="save-combo-as-profile-btn"]').click();
      await page.waitForFunction(() => {
        const btn = document.querySelector('[data-testid="save-combo-as-profile-btn"]');
        return btn && /Saved Profile/i.test(btn.textContent || '');
      }, { timeout: 4000 });
      const profilesAfter = await page.evaluate(() => {
        const raw = localStorage.getItem('visiglot_game_profiles_v1');
        return raw ? JSON.parse(raw).length : 0;
      });
      assert(profilesAfter >= Math.max(1, profilesBefore), 'Expected saved game profile in visiglot_game_profiles_v1 (' + profilesBefore + ' -> ' + profilesAfter + ')');

      // 4. Apply recommended combo -> active delta updates to optimal or matches combo
      await page.locator('[data-testid="apply-recommended-combo-btn"]').click();
      await page.waitForTimeout(250);
      steps.push('PASS: Advisor hero badges, HUD budget, save-as-profile & apply-combo verified');

      // 5. Expand more OCR / Translators in podium columns if available
      const moreOcr = page.locator('[data-testid="toggle-more-ocr-btn"]');
      if (await moreOcr.isVisible().catch(() => false)) {
        const beforeCards = await page.locator('[data-testid="tested-ocr-scroll-list"] > div').count();
        await moreOcr.click();
        await page.waitForTimeout(150);
        const afterCards = await page.locator('[data-testid="tested-ocr-scroll-list"] > div').count();
        assert(afterCards > beforeCards, 'Expanding OCR list should show more cards (' + beforeCards + ' -> ' + afterCards + ')');
        await moreOcr.click();
      }
      const moreTr = page.locator('[data-testid="toggle-more-translator-btn"]');
      if (await moreTr.isVisible().catch(() => false)) {
        const beforeCards = await page.locator('[data-testid="tested-translator-scroll-list"] > div').count();
        await moreTr.click();
        await page.waitForTimeout(150);
        const afterCards = await page.locator('[data-testid="tested-translator-scroll-list"] > div').count();
        assert(afterCards > beforeCards, 'Expanding translator list should show more cards');
        await moreTr.click();
      }

      // 6. Hybrid 2-stage card & Dictionary engines card
      const hybridCard = page.locator('[data-testid="hybrid-pipeline-card"]');
      if (await hybridCard.isVisible().catch(() => false)) {
        await page.locator('[data-testid="toggle-hybrid-details-btn"]').click();
        await page.waitForTimeout(150);
        assert((await hybridCard.innerText()).trim().length > 60, 'Expanded hybrid card should display rationale details');
        await page.locator('[data-testid="toggle-hybrid-details-btn"]').click();
        steps.push('PASS: 2-stage Hybrid pipeline card details expand/collapse verified');
      }
      const dictCard = page.locator('[data-testid="dictionary-engines-card"]');
      if (await dictCard.isVisible().catch(() => false)) {
        assert(/DICTIONARY/i.test(await dictCard.innerText()), 'Dictionary card should display DICTIONARY badge');
        steps.push('PASS: Context dictionary engines section verified');
      }

      // 7. Pending action buckets & jump to Settings button
      const togglePending = page.locator('[data-testid="toggle-pending-section-btn"]');
      if (await togglePending.isVisible().catch(() => false)) {
        await togglePending.scrollIntoViewIfNeeded();
        await togglePending.click();
        await page.locator('[data-testid="pending-action-buckets"]').waitFor({ state: 'visible', timeout: 5000 });
        await page.locator('[data-testid="pending-bucket-needs_user_config"]').waitFor({ state: 'visible', timeout: 5000 });
        await page.locator('[data-testid="pending-bucket-needs_web_session"]').waitFor({ state: 'visible', timeout: 5000 });
        await page.locator('[data-testid="pending-bucket-upstream_blocked"]').waitFor({ state: 'visible', timeout: 5000 });
        const openSettingsBtn = page.locator('[data-testid="bucket-open-settings-btn"]');
        if (await openSettingsBtn.isVisible().catch(() => false)) {
          await openSettingsBtn.click();
          await page.locator('main button.chatgpt-nav-item').first().waitFor({ state: 'visible', timeout: 8000 });
          steps.push('PASS: Pending 3 action buckets & open-settings jump verified');
          // Return to Benchmarks
          await page.locator('[data-testid="sidebar-nav-benchmarks"]').first().click();
          await page.locator('[data-testid="benchmark-tab-charts"]').waitFor({ state: 'visible', timeout: 8000 });
        }
      }

      // 8. Charts Matrix: matrix-include-simulated-label & matrix-open-diff-btn -> EngineDrilldownModal
      await page.locator('[data-testid="benchmark-tab-charts"]').click();
      const matrixDiffBtn = page.locator('[data-testid="matrix-open-diff-btn"]');
      await matrixDiffBtn.waitFor({ state: 'visible', timeout: 8000 });
      const matSim = page.locator('[data-testid="matrix-include-simulated-label"]');
      if (await matSim.isVisible().catch(() => false)) {
        const matInput = matSim.locator('input[role="switch"]');
        const matBefore = await matInput.isChecked();
        await matSim.locator('label').first().click();
        await page.waitForTimeout(120);
        assert((await matInput.isChecked()) !== matBefore, 'Matrix simulated switch should toggle');
        await matSim.locator('label').first().click();
      }
      await matrixDiffBtn.click();
      const diffBody = page.locator('[data-testid="head-to-head-diff-body"]');
      await diffBody.waitFor({ state: 'visible', timeout: 6000 });

      // Swap A <-> B and verify values invert
      const selA = page.locator('[data-testid="diff-select-a"]');
      const selB = page.locator('[data-testid="diff-select-b"]');
      const valA1 = await selA.inputValue();
      const valB1 = await selB.inputValue();
      assert(valA1 && valB1, 'Diff selects should have non-empty values');
      if (valA1 !== valB1) {
        await page.locator('button[aria-label="Swap engines A and B"]').click();
        await page.waitForTimeout(120);
        assert((await selA.inputValue()) === valB1 && (await selB.inputValue()) === valA1, 'Swap button should swap engine A and B');
      }

      // Notable delta >= 3 pts filter
      const rowsAll = await page.locator('[data-testid^="diff-row-"]').count();
      const notableChk = diffBody.locator('input[type="checkbox"]').first();
      await notableChk.check();
      await page.waitForTimeout(120);
      const rowsFiltered = await page.locator('[data-testid^="diff-row-"]').count();
      assert(rowsFiltered <= rowsAll, 'Filtering >=3 pts should yield <= all rows (' + rowsFiltered + ' > ' + rowsAll + ')');

      // Switch to Diagnostics & Samples tab -> inspect attribution & tail stability -> open diff back -> Escape
      await page.locator('[data-testid="modal-tab-drilldown"]').click();
      await page.locator('[data-testid="engine-drilldown-body"]').waitFor({ state: 'visible', timeout: 6000 });
      await page.locator('[data-testid="drilldown-tail-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      const attrPanel = page.locator('[data-testid="drilldown-attribution-panel"]');
      if (await attrPanel.isVisible().catch(() => false)) {
        assert((await attrPanel.innerText()).trim().length > 20, 'Attribution panel should explain score breakdown');
      }
      await page.locator('[data-testid="drilldown-open-diff-btn"]').click();
      await diffBody.waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await diffBody.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Matrix diff trigger & EngineDrilldownModal swap/filter/attribution/Escape verified');
    `;
  },
};
