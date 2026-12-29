/**
 * E2E spec: Settings edge cases not covered by settings-and-modals:
 *   - Backup include-secrets Switch toggle & Settings import button present
 *   - Cleanup master enabled Switch stops rules in live sandbox
 *   - Cleanup case-sensitive rule matches exact casing only in live sandbox
 *   - Glossary master enabled Switch persists across reload
 *   - Translation Memory TMX file import via hidden file input & feedback banner
 */

export const spec = {
  name: 'settings-backup-and-tm-edges',
  description: 'Backup secrets toggle, cleanup master/case toggles, glossary toggle & TMX import',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const settingsNav = page.locator('aside button').filter({ hasText: /Settings/i }).last();
      await settingsNav.click();
      const generalTab = page.locator('main button:visible').filter({ hasText: /^General$/i }).first();
      await generalTab.waitFor({ state: 'visible', timeout: 8000 });
      await generalTab.click();

      // 1. Backup include-secrets Switch toggle
      const secretsWrap = page.locator('[data-testid="settings-backup-include-secrets"]');
      await secretsWrap.scrollIntoViewIfNeeded();
      await secretsWrap.waitFor({ state: 'visible', timeout: 5000 });
      const secretsInput = secretsWrap.locator('input[role="switch"]');
      const initSecrets = await secretsInput.isChecked();
      await secretsWrap.locator('label').first().click();
      assert((await secretsInput.isChecked()) !== initSecrets, 'Backup include-secrets switch should toggle');
      await secretsWrap.locator('label').first().click();
      assert((await secretsInput.isChecked()) === initSecrets, 'Backup include-secrets switch should toggle back');
      assert(await page.locator('[data-testid="settings-import-profile-btn"]').isEnabled(), 'Import profile button should be enabled');
      steps.push('PASS: Backup include-secrets Switch & import button verified');

      // 2. Navigate to Glossary & Cleanup section via Settings Quick Search
      const quickSearchInput = page.locator('[data-testid="settings-quick-search-input"]').first();
      await quickSearchInput.fill('glossary');
      await page.locator('[data-testid="settings-quick-search-results"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-search-result-translation-glossary"]').first().click();

      const glossSection = page.locator('[data-testid="glossary-enabled-toggle"]');
      await glossSection.waitFor({ state: 'visible', timeout: 8000 });
      await glossSection.scrollIntoViewIfNeeded();

      // Toggle Glossary master enabled switch & verify reload persistence
      const glossSwitch = glossSection.locator('input[role="switch"]');
      const initGloss = await glossSwitch.isChecked();
      await glossSection.locator('label').first().click();
      const nextGloss = await glossSwitch.isChecked();
      assert(nextGloss !== initGloss, 'Glossary master switch should flip');

      // 3. Cleanup case-sensitive rule + master enabled toggle in live sandbox
      const cleanupSection = page.locator('[data-testid="cleanup-rules-section"]');
      await cleanupSection.scrollIntoViewIfNeeded();
      const stageSel = page.locator('[data-testid="cleanup-rule-stage-select"]');
      await stageSel.selectOption('post');
      const regexToggle = page.locator('[data-testid="cleanup-rule-regex-toggle"]');
      if (await regexToggle.isChecked()) await regexToggle.uncheck();
      const caseToggle = page.locator('[data-testid="cleanup-rule-case-toggle"]');
      if (!(await caseToggle.isChecked())) await caseToggle.check();

      await page.locator('[data-testid="cleanup-rule-pattern-input"]').fill('Hero');
      await page.locator('[data-testid="cleanup-rule-replacement-input"]').fill('Knight');
      await page.locator('[data-testid="cleanup-rule-add-btn"]').click();
      await page.waitForTimeout(150);

      const sandboxInput = page.locator('[data-testid="cleanup-sandbox-input"]');
      await sandboxInput.fill('Hero met hero');
      const postOutSensitive = (await page.locator('[data-testid="cleanup-sandbox-post-output"]').innerText()).trim();
      assert(postOutSensitive === 'Knight met hero', 'Case-sensitive cleanup should replace only Hero, got: ' + postOutSensitive);

      // Turn master cleanup toggle OFF and verify sandbox stops rewriting
      const cleanupMaster = page.locator('[data-testid="cleanup-rules-enabled-toggle"]');
      const cleanupSwitch = cleanupMaster.locator('input[role="switch"]');
      if (await cleanupSwitch.isChecked()) {
        await cleanupMaster.locator('label').first().click();
        await page.waitForTimeout(150);
        const postOutDisabled = (await page.locator('[data-testid="cleanup-sandbox-post-output"]').innerText()).trim();
        assert(postOutDisabled === 'Hero met hero', 'Disabled cleanup master switch should leave text unchanged, got: ' + postOutDisabled);
        await cleanupMaster.locator('label').first().click();
      }
      steps.push('PASS: Cleanup case-sensitive rule & master enabled Switch verified in sandbox');

      // 4. Translation Memory TMX file import via hidden input
      const tmInput = page.locator('[data-testid="tm-import-input"]');
      await page.locator('[data-testid="tm-manager-section"]').scrollIntoViewIfNeeded();
      const tmxPayload = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<tmx version="1.4"><body>',
        '<tu><tuv xml:lang="en"><seg>Ancient Relic</seg></tuv><tuv xml:lang="pl"><seg>Starożytny Relikt</seg></tuv></tu>',
        '</body></tmx>',
      ].join('');
      await tmInput.setInputFiles({
        name: 'e2e_import.tmx',
        mimeType: 'application/xml',
        buffer: Buffer.from(tmxPayload, 'utf8'),
      });
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="tm-manager-section"]')?.innerText || '').includes('Ancient Relic'),
        null,
        { timeout: 6000 }
      );
      steps.push('PASS: TMX file import populated Translation Memory manager');

      // 5. Save settings, reload & verify Glossary enabled toggle persisted
      const saveBtn = page.locator('button:visible').filter({ hasText: /Save Settings|Save changes|^Save$/i }).first();
      await saveBtn.waitFor({ state: 'visible', timeout: 5000 });
      await saveBtn.click();
      await page.waitForFunction(() => {
        const raw = localStorage.getItem('visiglot_browser_settings_v1');
        return Boolean(raw && JSON.parse(raw)?.translation?.glossary_enabled !== undefined);
      }, null, { timeout: 5000 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      const persistedGloss = await page.evaluate(() => {
        const raw = localStorage.getItem('visiglot_browser_settings_v1');
        return raw ? JSON.parse(raw)?.translation?.glossary_enabled : undefined;
      });
      assert(persistedGloss === nextGloss, 'Glossary master enabled toggle did not persist across reload (expected ' + nextGloss + ', got ' + persistedGloss + ')');
      steps.push('PASS: Glossary master toggle reload persistence verified');
    `;
  },
};
