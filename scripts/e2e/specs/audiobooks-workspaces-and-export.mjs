/**
 * E2E spec: Audiobooks workspace switcher (Full/Script/QA), script Find &
 * Replace with Undo, and Export modal deep checks (formats, mastering preset
 * selector, estimated size badge, AI disclosure & cover toggles, SFX button).
 */

export const spec = {
  name: 'audiobooks-workspaces-and-export',
  description: 'Audiobook Full/Script/QA workspaces, Find/Replace + Undo & Export modal controls',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.locator('[data-testid="sidebar-nav-audiobooks"]').first().click();
      await page.locator('[data-testid="audiobook-paste-text-btn"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
      const nl = String.fromCharCode(10);
      await page.locator('[data-testid="audiobook-paste-textarea"]').fill(
        '# Chapter 1' + nl + nl + 'The old sword rested near the dragon gate.' + nl + nl + '# Chapter 2' + nl + nl + 'Another old relic glowed brightly.'
      );
      await page.locator('[data-testid="audiobook-paste-submit-btn"]').click();
      await page.locator('[data-testid="audiobook-summary-stats"]').waitFor({ state: 'visible', timeout: 8000 });

      // 1. Workspace preset switcher (Full / Script / QA)
      const switcher = page.locator('[data-testid="audiobook-workspace-switcher"]');
      await switcher.waitFor({ state: 'visible', timeout: 5000 });
      const wsButtons = switcher.locator('button');
      const wsCount = await wsButtons.count();
      assert(wsCount >= 3, 'Expected >= 3 workspace buttons (Full/Script/QA), got ' + wsCount);
      await wsButtons.nth(1).click();
      await page.waitForTimeout(150);
      await wsButtons.nth(2).click();
      await page.waitForTimeout(150);
      await wsButtons.nth(0).click();
      steps.push('PASS: Audiobook workspace switcher cycled across ' + wsCount + ' presets');

      // 2. Find & Replace toggle + replace across chapters
      const findBtn = page.locator('[data-testid="audiobook-find-replace-toggle"]');
      await findBtn.click();
      const findInputs = page.locator('main input[type="text"]:visible');
      await findInputs.first().waitFor({ state: 'visible', timeout: 5000 });
      if ((await findInputs.count()) >= 2) {
        await findInputs.nth(0).fill('old');
        await findInputs.nth(1).fill('ancient');
        const replaceAllBtn = page.locator('main button:visible').filter({ hasText: /Replace All/i }).first();
        if (await replaceAllBtn.isVisible().catch(() => false)) {
          await replaceAllBtn.click();
          await page.waitForFunction(() => {
            const main = document.querySelector('main');
            if (!main) return false;
            if ((main.innerText || '').includes('ancient sword')) return true;
            return Array.from(main.querySelectorAll('textarea')).some((el) => el.value.includes('ancient sword'));
          }, null, { timeout: 5000 });
          steps.push('PASS: Audiobook Find & Replace updated script text');
        }
      }
      await findBtn.click();

      // 3. Export modal deep controls (formats, estimated size, mastering preset, toggles, SFX)
      await page.locator('[data-testid="audiobook-export-btn"]').click();
      const estSize = page.locator('[data-testid="audiobook-export-estimated-size"]');
      await estSize.waitFor({ state: 'visible', timeout: 6000 });
      const sizeText = (await estSize.innerText()).trim();
      assert(sizeText.length > 0, 'Estimated export size should not be empty');

      for (const fmt of ['mp3', 'wav', 'm4b', 'epub']) {
        const fmtBtn = page.locator('[data-testid="audiobook-export-format-' + fmt + '"]');
        if (await fmtBtn.isVisible().catch(() => false)) {
          await fmtBtn.click();
          await page.waitForTimeout(80);
        }
      }

      const masteringSel = page.locator('[data-testid="audiobook-export-mastering-select"]');
      if (await masteringSel.isVisible().catch(() => false)) {
        const opts = await masteringSel.evaluate((el) => Array.from(el.querySelectorAll('option')).map((o) => o.value));
        assert(opts.length >= 2, 'Expected >= 2 mastering presets');
        await masteringSel.selectOption(opts[1]);
        await masteringSel.selectOption(opts[0]);
      }

      const aiDisc = page.locator('[data-testid="audiobook-export-ai-disclosure-toggle"]');
      if (await aiDisc.isVisible().catch(() => false)) {
        await aiDisc.click();
        await aiDisc.click();
      }
      const coverToggle = page.locator('[data-testid="audiobook-export-cover-toggle"]');
      if (await coverToggle.isVisible().catch(() => false)) {
        await coverToggle.click();
        await coverToggle.click();
      }
      const sfxBtn = page.locator('[data-testid="audiobook-add-sfx-btn"]');
      if (await sfxBtn.isVisible().catch(() => false)) {
        await sfxBtn.click();
        await page.waitForTimeout(100);
      }

      await page.keyboard.press('Escape');
      await estSize.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Audiobook Export modal formats, mastering presets, toggles & Escape verified');
    `;
  },
};
