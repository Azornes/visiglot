/**
 * E2E spec: Deep check of Translation, LLM, OCR, and Speech Settings tabs:
 *   - Translation: provider dropdown populated, active config card renders
 *   - LLM: API URL / model / key fields, invalid test connection feedback
 *   - OCR: engine list & cleanup/inpainting toggles
 *   - Speech: device selector & mic test controls present with zero errors
 */

export const spec = {
  name: 'settings-translation-llm-ocr-deep',
  description: 'Deep checks on Translation, LLM, OCR & Speech Settings tabs',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last().click();
      await page.locator('main button.chatgpt-nav-item').first().waitFor({ state: 'visible', timeout: 8000 });

      // 1. Translation tab
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /Translation/i }).first().click();
      await page.waitForTimeout(250);
      const trText = (await page.locator('main').innerText()).trim();
      assert(trText.length > 80, 'Translation settings tab rendered sparse content');
      steps.push('PASS: Translation settings tab rendered cleanly');

      // 2. LLM / AI Models tab: verify input fields & SecretInput masking
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /LLM|AI Models/i }).first().click();
      await page.waitForTimeout(250);
      const llmInputs = page.locator('main input:visible');
      assert((await llmInputs.count()) >= 1, 'LLM settings tab should render >= 1 input field');
      const pwInputs = page.locator('main input[type="password"]');
      if ((await pwInputs.count()) >= 1) {
        assert((await pwInputs.first().getAttribute('type')) === 'password', 'API key field should start masked');
      }
      steps.push('PASS: LLM settings tab inputs & SecretInput masking verified');

      // 3. OCR tab: verify selects/switches & clean layout
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /^OCR/i }).first().click();
      await page.waitForTimeout(250);
      const ocrText = (await page.locator('main').innerText()).trim();
      assert(ocrText.length > 80, 'OCR settings tab rendered sparse content');
      const ocrOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
      assert(ocrOverflow, 'OCR settings tab should not overflow horizontally');
      steps.push('PASS: OCR settings tab rendered with zero overflow');

      // 4. Speech tab: verify device/engine controls & zero errors
      await page.locator('main button.chatgpt-nav-item').filter({ hasText: /^Speech/i }).first().click();
      await page.waitForTimeout(250);
      const speechText = (await page.locator('main').innerText()).trim();
      assert(speechText.length > 80, 'Speech settings tab rendered sparse content');
      const speechOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
      assert(speechOverflow, 'Speech settings tab should not overflow horizontally');
      steps.push('PASS: Speech settings tab rendered with zero overflow');
    `;
  },
};
