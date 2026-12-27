/**
 * E2E spec: Settings (General, Offline mode, Live MCP toggle, Backup Export &
 * Import round-trip + corrupted JSON error feedback, Quick Search, Glossary CSV
 * import overwrite, Text Cleanup Rules + Sandbox, TM Manager, all tabs EN check,
 * Appearance dropdown, About live resource version check), Command Palette,
 * SpeechRecordingsModal, Hotkeys capture, Onboarding, What's New & Model Center.
 */

import { loadAppVersions } from '../runner.mjs';

export const spec = {
  name: 'settings-and-modals',
  description: 'Settings, Backup round-trip/errors, Glossary, Cleanup, About, Palette & modals',
  preambleOptions: { seedHistory: true },
  buildBody() {
    const { appVersion, sharedUiVersion, sharedUiUpdateVersion } = loadAppVersions();
    return `
      const settingsNav = page.locator('aside button').filter({ hasText: /Settings/i }).last();
      await settingsNav.click();
      await page.waitForTimeout(450);

      const settingsNavText = await page.locator('main').innerText();
      assert(!settingsNavText.includes('Główne i Wygląd'), 'Settings leaked Polish group header');

      const generalTab = page.locator('main button:visible').filter({ hasText: /^General$/i }).first();
      await generalTab.waitFor({ state: 'visible', timeout: 5000 });
      await generalTab.click();

      // General controls + Backup Export
      await page.locator('[data-testid="settings-backup-include-profiles"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-offline-mode-toggle"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-live-mcp-toggle-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-backup-include-tm"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-backup-include-history"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-export-profile-btn"]').click();
      await page.locator('[data-testid="settings-backup-feedback"]').waitFor({ state: 'visible', timeout: 5000 });

      // Negative test: Corrupted backup JSON triggers error banner
      await page.locator('[data-testid="settings-import-profile-input"]').setInputFiles({
        name: 'corrupted-backup.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{not valid json', 'utf8'),
      });
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="settings-backup-feedback"]')?.textContent || '').toLowerCase().includes('json'),
        null,
        { timeout: 5000 }
      );
      const errFeedbackClass = await page.locator('[data-testid="settings-backup-feedback"]').getAttribute('class');
      assert(errFeedbackClass && errFeedbackClass.includes('rose'), 'Corrupted JSON should render error feedback banner');

      // Valid Backup JSON round-trip: import glossary entry & verify it appears in Glossary Manager
      const validBackup = {
        app: 'visiglot',
        schemaVersion: 2,
        exportedAt: new Date().toISOString(),
        redactedSecrets: true,
        settings: {
          translation: {
            glossary_enabled: true,
            glossary_entries: [
              { id: 'backup-gloss-1', source: 'Backup Phoenix', target: 'Przywrócony Feniks', enabled: true },
            ],
          },
        },
      };
      await page.locator('[data-testid="settings-import-profile-input"]').setInputFiles({
        name: 'valid-backup.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(validBackup), 'utf8'),
      });
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="settings-backup-feedback"]')?.className || '').includes('emerald'),
        null,
        { timeout: 5000 }
      );
      steps.push('PASS: Backup export, corrupted JSON rejection & valid v2 JSON import verified');

      // Quick Search -> jump to Translation Glossary
      const quickSearchInput = page.locator('[data-testid="settings-quick-search-input"]').first();
      await quickSearchInput.fill('glossary');
      await page.locator('[data-testid="settings-quick-search-results"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="settings-search-result-translation-glossary"]').first().click();
      await page.waitForTimeout(300);

      // Verify imported backup entry + add new entry + CSV overwrite import
      await page.locator('[data-testid="glossary-source-input"]').first().fill('Soul Core');
      await page.locator('[data-testid="glossary-target-input"]').first().fill('Spirit Core');
      await page.locator('[data-testid="glossary-add-btn"]').first().click();
      await page.waitForTimeout(200);
      const glossListText = await page.locator('[data-testid="glossary-entries-list"]').innerText();
      assert(
        glossListText.includes('Backup Phoenix') &&
          glossListText.includes('Przywrócony Feniks') &&
          glossListText.includes('Soul Core') &&
          glossListText.includes('Spirit Core'),
        'Glossary list missing backup or newly added entries: ' + glossListText.slice(0, 200)
      );

      await page.locator('[data-testid="glossary-export-json-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="glossary-export-csv-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="glossary-import-toggle-btn"]').click();
      await page.locator('[data-testid="glossary-import-textarea"]').fill(
        'source,target' + String.fromCharCode(10) + 'Soul Core,Updated Spirit Core' + String.fromCharCode(10) + 'Void Blade,Ostrze Pustki'
      );
      await page.locator('[data-testid="glossary-import-preview"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="glossary-import-merge-mode"]').selectOption('overwrite');
      await page.locator('[data-testid="glossary-import-confirm-btn"]').click();
      await page.waitForTimeout(200);
      const glossAfterImport = await page.locator('[data-testid="glossary-entries-list"]').innerText();
      assert(
        glossAfterImport.includes('Void Blade') && glossAfterImport.includes('Updated Spirit Core'),
        'Glossary CSV overwrite import failed'
      );
      steps.push('PASS: Glossary Manager (backup import, add & CSV overwrite preview) verified');

      // Text Cleanup Rules & Live Pre/Post Sandbox
      await page.locator('[data-testid="cleanup-rules-section"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="cleanup-preset-strip_rich_tags"]').click();
      await page.waitForTimeout(150);
      const preSandboxText = await page.locator('[data-testid="cleanup-sandbox-pre-output"]').innerText();
      assert(!preSandboxText.includes('<color=') && preSandboxText.includes('Ancient'), 'Strip rich tags preset failed');
      const patternInput = page.locator('[data-testid="cleanup-rule-pattern-input"]');
      await patternInput.fill('[unclosed');
      await page.locator('[data-testid="cleanup-rule-error"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="cleanup-rule-stage-select"]').selectOption('post');
      await page.locator('[data-testid="cleanup-rule-regex-toggle"]').uncheck();
      await patternInput.fill('Dragon');
      await page.locator('[data-testid="cleanup-rule-replacement-input"]').fill('Wyvern');
      await page.locator('[data-testid="cleanup-rule-add-btn"]').click();
      await page.waitForTimeout(150);
      assert((await page.locator('[data-testid="cleanup-sandbox-post-output"]').innerText()).includes('Wyvern'), 'Custom POST rule failed');
      steps.push('PASS: Text Cleanup Rules & Live Pre/Post Sandbox verified');

      // Translation Memory Manager
      await page.locator('[data-testid="tm-manager-section"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="tm-search-input"]').fill('Eternal');
      await page.locator('[data-testid="tm-search-input"]').fill('');
      await page.locator('[data-testid="tm-export-tmx-btn"]').waitFor({ state: 'visible', timeout: 5000 });

      // All extracted tabs EN check (strict)
      const tabChecks = [
        { pattern: /^Subtitles/i, forbidden: 'Konfiguruj wielkość paczek' },
        { pattern: /^OCR/i, forbidden: 'Rozpoznawanie tekstu (OCR)' },
        { pattern: /^Translation/i, forbidden: 'Tłumaczenia tekstu' },
        { pattern: /^LLM|AI Models/i, forbidden: 'Modele LLM i AI' },
        { pattern: /^Speech/i, forbidden: 'Rozpoznawanie mowy (Speech-to-Text)' },
        { pattern: /^TTS|Speech Synthesis|Voice Synthesis|Text-to-Speech/i, forbidden: 'Synteza mowy (Text-to-Speech)' },
        { pattern: /^Model Center/i, forbidden: 'Centrum Modeli' },
        { pattern: /^Plugins/i, forbidden: 'Menedżer wtyczek' },
      ];
      for (const tc of tabChecks) {
        const tabBtn = page.locator('main button:visible').filter({ hasText: tc.pattern }).first();
        await tabBtn.waitFor({ state: 'visible', timeout: 5000 });
        await tabBtn.click();
        await page.waitForTimeout(200);
        const tabBody = await page.locator('main').innerText();
        assert(!tabBody.includes(tc.forbidden), 'Settings tab leaked Polish text: ' + tc.forbidden);
        if (String(tc.pattern).includes('TTS')) {
          const runtimeSubTab = page.locator('main button:visible').filter({ hasText: /Dubbing & Hardware/i }).first();
          await runtimeSubTab.waitFor({ state: 'visible', timeout: 5000 });
          await runtimeSubTab.click();
          await page.locator('[data-testid="tts-speaker-similarity-threshold-input"]').waitFor({ state: 'visible', timeout: 5000 });
          const restartInput = page.locator('[data-testid="tts-audiocpp-restart-every-input"]');
          if (await restartInput.isVisible().catch(() => false)) {
            await restartInput.waitFor({ state: 'visible', timeout: 5000 });
          }
        }
      }

      // Appearance tab (strict)
      const appearanceTab = page.locator('main button:visible').filter({ hasText: /^Appearance$/i }).first();
      await appearanceTab.waitFor({ state: 'visible', timeout: 5000 });
      await appearanceTab.click();
      await page.waitForTimeout(200);
      const appearanceBody = await page.locator('main').innerText();
      assert(
        !appearanceBody.includes('Koralowy') && !appearanceBody.includes('Ciepły Antracyt'),
        'Appearance tab leaked Polish preset labels'
      );
      const accentDropdownTrigger = page.locator('main button[aria-haspopup="listbox"]').first();
      await accentDropdownTrigger.waitFor({ state: 'visible', timeout: 5000 });
      await accentDropdownTrigger.click();
      const dropdownText = await page.locator('body').innerText();
      assert(
        dropdownText.includes('Coral (Visiglot)') || dropdownText.includes('Emerald'),
        'Expected localized EN color presets in Accent dropdown'
      );
      await page.keyboard.press('Escape');

      // About tab: live resource version checker (mocked GitHub API)
      const currentAppVersion = ${JSON.stringify(appVersion)};
      const currentSharedUiVersion = ${JSON.stringify(sharedUiVersion)};
      const nextSharedUiVersion = ${JSON.stringify(sharedUiUpdateVersion)};
      let mockSharedUiVersion = nextSharedUiVersion;
      await page.route('https://raw.githubusercontent.com/Azornes/visiglot/master/src-tauri/tauri.conf.json', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ version: currentAppVersion }),
        });
      });
      await page.route('https://raw.githubusercontent.com/Azornes/shared-ui/main/package.json', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ version: mockSharedUiVersion }),
        });
      });
      const aboutTab = page.locator('main button:visible').filter({ hasText: /^About$/i }).first();
      await aboutTab.waitFor({ state: 'visible', timeout: 5000 });
      await aboutTab.click();
      await page.locator('[data-testid="about-check-updates-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="about-resource-version-status"][data-status="update_available"]').first().waitFor({ state: 'visible', timeout: 8000 });
      const aboutBody = await page.locator('main').innerText();
      assert(
        aboutBody.includes('(latest: v' + currentAppVersion + ')') &&
          aboutBody.includes('(update: v' + nextSharedUiVersion + ')'),
        'About tab version check mismatch: ' + aboutBody.slice(0, 260)
      );
      assert(
        !aboutBody.includes('Zasoby i linki') && !aboutBody.includes('Sprawdź aktualizacje'),
        'About tab leaked Polish labels'
      );
      assert(
        (await page.locator('[data-testid="about-updates-summary"]').innerText()).includes('1 of 2'),
        'Expected 1 of 2 updates available'
      );
      mockSharedUiVersion = currentSharedUiVersion;
      const singleRefreshBtns = page.locator('[data-testid="about-check-single-btn"]');
      assert((await singleRefreshBtns.count()) === 2, 'Expected 2 per-resource refresh buttons');
      await singleRefreshBtns.nth(1).click();
      await page.waitForTimeout(300);
      assert(
        (await page.locator('[data-testid="about-updates-summary"]').innerText()).includes('2/2'),
        'Expected 2/2 up to date after refresh'
      );
      await page.unroute('https://raw.githubusercontent.com/Azornes/visiglot/master/src-tauri/tauri.conf.json');
      await page.unroute('https://raw.githubusercontent.com/Azornes/shared-ui/main/package.json');

      // Onboarding, What's New & Updater status
      await page.locator('[data-testid="about-setup-wizard-btn"]').click();
      await page.locator('[data-testid="onboarding-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="onboarding-modal"]').waitFor({ state: 'hidden', timeout: 5000 });

      await page.locator('[data-testid="about-whats-new-btn"]').click();
      await page.locator('[data-testid="whats-new-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="whats-new-modal"]').waitFor({ state: 'hidden', timeout: 5000 });

      await page.locator('[data-testid="about-check-update-btn"]').click();
      await page.locator('[data-testid="about-update-status"]').waitFor({ state: 'visible', timeout: 5000 });

      // Hotkeys handy-keys capture buttons
      const hotkeysTabBtn = page.locator('main button:visible').filter({ hasText: /Hotkeys|Shortcuts/i }).first();
      await hotkeysTabBtn.click();
      await page.locator('[data-testid="capture-handy-hotkey-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="capture-handy-llm-hotkey-btn"]').waitFor({ state: 'visible', timeout: 5000 });

      // Model Center advisor, diarize filter & quant select
      const modelCenterTabBtn = page.locator('main button:visible').filter({ hasText: /^Model Center$/i }).first();
      await modelCenterTabBtn.click();
      await page.locator('[data-testid="model-center-hardware-advisor"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="model-center-filter-diarize"]').click();
      await page.waitForTimeout(150);
      await page.locator('[data-testid="model-center-filter-all"]').click();
      const quantSelect = page.locator('[data-testid="model-center-quant-select"]').first();
      if (await quantSelect.count()) {
        const optionCount = await quantSelect.locator('option').count();
        if (optionCount > 1) {
          const secondVal = await quantSelect.locator('option').nth(1).getAttribute('value');
          if (secondVal) await quantSelect.selectOption(secondVal);
        }
      }
      steps.push('PASS: Settings tabs, Appearance, About version check, Hotkeys, Model Center & modals verified');

      // Global Command Palette (Ctrl+Shift+P)
      await page.keyboard.press('Control+Shift+P');
      const paletteModal = page.locator('[data-testid="command-palette-modal"]');
      await paletteModal.waitFor({ state: 'visible', timeout: 5000 });
      const paletteInput = page.locator('[data-testid="command-palette-input"]');
      await paletteInput.fill('Glossary');
      await paletteInput.press('Enter');
      await paletteModal.waitFor({ state: 'hidden', timeout: 5000 });
      await page.locator('[data-testid="glossary-source-input"]').waitFor({ state: 'visible', timeout: 5000 });

      await page.keyboard.press('Control+Shift+P');
      await paletteModal.waitFor({ state: 'visible', timeout: 5000 });
      await paletteInput.fill('Benchmarks');
      await paletteInput.press('Enter');
      await paletteModal.waitFor({ state: 'hidden', timeout: 5000 });
      await page.locator('[data-testid="open-snapshot-diff-btn"]').waitFor({ state: 'visible', timeout: 5000 });
      steps.push('PASS: Command Palette (Ctrl+Shift+P) navigation verified');

      // Speech Recordings modal
      await page.locator('aside button').filter({ hasText: /OCR|Translator/i }).first().click();
      await page.locator('[data-testid="ocr-input-mode-voice"]').first().click();
      await page.locator('[data-testid="ocr-recordings-history-btn"]').first().click();
      await page.locator('[data-testid="speech-recordings-modal"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="speech-recordings-modal"]').waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: SpeechRecordingsModal verified');
    `;
  },
};
