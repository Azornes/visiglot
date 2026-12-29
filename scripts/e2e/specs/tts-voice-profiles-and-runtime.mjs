/**
 * E2E spec: TTS Voice Profile CRUD lifecycle (create, edit via VoiceProfileEditorModal
 * with MossFormer2 denoise/superres controls, save Settings, persist across reload,
 * then delete & clean up).
 */

export const spec = {
  name: 'tts-voice-profiles-and-runtime',
  description: 'TTS Voice Profile CRUD, Editor modal (MossFormer2 btns) & reload persistence',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const openTtsTab = async () => {
        await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().waitFor({ state: 'visible', timeout: 8000 });
        await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
        await page.locator('main button.chatgpt-nav-item').first().waitFor({ state: 'visible', timeout: 8000 });
        await page.locator('main button.chatgpt-nav-item').filter({ hasText: /Speech Synthesis|\\(TTS\\)/i }).first().click();
        await page.locator('main button').filter({ hasText: /Style, Cloning & Profiles/i }).first().waitFor({ state: 'visible', timeout: 8000 });
        await page.locator('main button').filter({ hasText: /Style, Cloning & Profiles/i }).first().click();
        await page.locator('main input[placeholder*="Profile / Speaker name"]').first().waitFor({ state: 'visible', timeout: 8000 });
      };

      await openTtsTab();

      // 1. Add a new Voice Profile
      const nameInput = page.locator('main input[placeholder*="Profile / Speaker name"]').first();
      await nameInput.fill('E2E Narrator PL');
      const saveProfileBtn = page.locator('main button').filter({ hasText: /^Save Profile$/i }).first();
      await saveProfileBtn.click();
      await page.waitForTimeout(200);
      assert(
        (await page.locator('main').innerText()).includes('E2E Narrator PL'),
        'New voice profile E2E Narrator PL should appear in list'
      );

      // 2. Open VoiceProfileEditorModal, verify MossFormer2 buttons & edit notes
      await page.locator('main button[aria-label="Edit"], main button[data-tooltip="Edit"]').first().click();
      const dialog = page.locator('[role="dialog"]').first();
      await dialog.waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="voice-profile-denoise-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="voice-profile-superres-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      const holderInput = dialog.locator('input[placeholder*="Jan Kowalski"]').first();
      await holderInput.fill('E2E Rights Holder');
      await dialog.locator('button[type="submit"]').click();
      await dialog.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: Voice Profile created & VoiceProfileEditorModal controls verified');

      // 3. Persist Settings across reload (including edited consent holder)
      await page.locator('main button.btn-primary:visible').filter({ hasText: /Save|Zapisz/i }).first().click();
      await page.waitForTimeout(300);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await openTtsTab();
      assert(
        (await page.locator('main').innerText()).includes('E2E Narrator PL'),
        'Voice profile E2E Narrator PL did not persist across reload'
      );
      await page.locator('main button[aria-label="Edit"], main button[data-tooltip="Edit"]').first().click();
      const reloadedDialog = page.locator('[role="dialog"]').first();
      await reloadedDialog.waitFor({ state: 'visible', timeout: 5000 });
      const reloadedHolder = await reloadedDialog.locator('input[placeholder*="Jan Kowalski"]').first().inputValue();
      assert(
        reloadedHolder === 'E2E Rights Holder',
        'Edited consent holder did not persist across reload: ' + reloadedHolder
      );
      await reloadedDialog.locator('button').filter({ hasText: /^Cancel$/i }).first().click();
      await reloadedDialog.waitFor({ state: 'hidden', timeout: 5000 });

      // 4. Delete Voice Profile & save clean state
      const removeBtn = page.locator('main button[aria-label*="Remove voice profile" i], main button[data-tooltip*="Remove voice profile" i]').first();
      await removeBtn.waitFor({ state: 'visible', timeout: 5000 });
      await removeBtn.click();
      await page.waitForTimeout(200);
      assert(
        !(await page.locator('main').innerText()).includes('E2E Narrator PL'),
        'Voice profile E2E Narrator PL should be removed'
      );
      await page.locator('main button.btn-primary:visible').filter({ hasText: /Save|Zapisz/i }).first().click();
      await page.waitForTimeout(200);
      steps.push('PASS: Voice Profile reload persistence & delete verified');
    `;
  },
};
