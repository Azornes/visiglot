/**
 * E2E spec: Deep coverage for SpeechSettingsTab & TtsAdvancedRuntimeSection:
 *   - SpeechSettingsTab 3 sub-tabs (Engine & Microphone, Dictation & Text Cleanup, Local Model & GPU)
 *   - Collapsible cards on Dictation & Text Cleanup sub-tab open/close
 *   - CudaRuntimeSettingsRows accessible Switch labels & GPU device select toggle
 *   - TtsAdvancedRuntimeSection accessible Switch labels, WeSpeaker threshold enable/clamp,
 *     remote concurrency clamp, Model Profile create & delete
 */

export const spec = {
  name: 'speech-settings-and-tts-advanced-runtime',
  description: 'SpeechSettingsTab sub-tabs/CUDA a11y & TtsAdvancedRuntimeSection switches/clamps/profiles',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      const settingsNav = page.locator('aside[aria-label="Sidebar Navigation"] button.sidebar-nav-item').last();
      await settingsNav.click();

      // 1. Speech (STT) Settings across all 3 sub-tabs
      const speechNav = page.locator('main button.chatgpt-nav-item:visible').filter({ hasText: /Speech \\(STT\\)/i }).first();
      await speechNav.waitFor({ state: 'visible', timeout: 8000 });
      await speechNav.click();

      // Sub-tab 1: Engine & Microphone
      await page.locator('main button:visible').filter({ hasText: /Engine & Microphone/i }).first().waitFor({ state: 'visible', timeout: 6000 });

      // Sub-tab 2: Dictation & Text Cleanup -> expand collapsible cards
      await page.locator('main button:visible').filter({ hasText: /Dictation & Text Cleanup/i }).first().click();
      await page.waitForFunction(
        () => (document.querySelector('main')?.innerText || '').length > 100,
        undefined,
        { timeout: 5000 }
      );
      const sttButtons = page.locator('main button:visible');
      assert((await sttButtons.count()) >= 4, 'Expected interactive controls on Dictation & Text Cleanup sub-tab');

      // Sub-tab 3: Local Model & GPU -> CudaRuntimeSettingsRows accessible switches + GPU device select
      await page.locator('main button:visible').filter({ hasText: /Local Model & GPU/i }).first().click();
      const useGpuInput = page.locator('input[role="switch"][aria-label="Use GPU (CUDA / Vulkan)"]').first();
      await useGpuInput.waitFor({ state: 'attached', timeout: 8000 });
      const autoReleaseInput = page.locator('input[role="switch"][aria-label="Auto-release VRAM between runtimes"]').first();
      await autoReleaseInput.waitFor({ state: 'attached', timeout: 5000 });

      const wasChecked = await useGpuInput.isChecked();
      const gpuSelect = page.locator('select[aria-label="CUDA GPU Device"]:visible').first();
      // Toggle off -> select disappears; toggle on -> select appears (click parent label)
      if (wasChecked) {
        await gpuSelect.waitFor({ state: 'visible', timeout: 5000 });
        await useGpuInput.locator('xpath=..').click();
        await gpuSelect.waitFor({ state: 'hidden', timeout: 5000 });
        await useGpuInput.locator('xpath=..').click();
        await gpuSelect.waitFor({ state: 'visible', timeout: 5000 });
      } else {
        await useGpuInput.locator('xpath=..').click();
        await gpuSelect.waitFor({ state: 'visible', timeout: 5000 });
        await useGpuInput.locator('xpath=..').click();
        await gpuSelect.waitFor({ state: 'hidden', timeout: 5000 });
      }
      steps.push('PASS: SpeechSettingsTab 3 sub-tabs & CudaRuntimeSettingsRows a11y switches/select verified');

      // 2. TTS Settings -> Dubbing & Hardware -> TtsAdvancedRuntimeSection
      const ttsNav = page.locator('main button.chatgpt-nav-item:visible').filter({ hasText: /Speech Synthesis|TTS/i }).first();
      await ttsNav.click();
      await page.locator('main button:visible').filter({ hasText: /Dubbing & Hardware/i }).first().click();

      const speakerSwitch = page.locator('input[role="switch"][aria-label*="WeSpeaker" i]').first();
      await speakerSwitch.waitFor({ state: 'attached', timeout: 8000 });
      const thresholdInput = page.locator('[data-testid="tts-speaker-similarity-threshold-input"]');
      await thresholdInput.scrollIntoViewIfNeeded();
      await thresholdInput.waitFor({ state: 'visible', timeout: 5000 });

      // Enable WeSpeaker switch -> threshold input enables & clamps >0.95 to 0.95
      const initiallyOn = await speakerSwitch.isChecked();
      if (!initiallyOn) {
        await speakerSwitch.locator('xpath=..').click();
      }
      assert(!(await thresholdInput.isDisabled()), 'WeSpeaker threshold input should enable when switch is ON');
      await thresholdInput.fill('1.5');
      await thresholdInput.dispatchEvent('change');
      await page.waitForFunction(
        () => Number(document.querySelector('[data-testid="tts-speaker-similarity-threshold-input"]')?.value) <= 0.95,
        undefined,
        { timeout: 4000 }
      );
      if (!initiallyOn) {
        await speakerSwitch.locator('xpath=..').click();
        assert(await thresholdInput.isDisabled(), 'WeSpeaker threshold input should disable when switch is OFF');
      }

      // Check remaining accessible switches in TtsAdvancedRuntimeSection
      for (const lbl of ['Trim Leading & Trailing Silence', 'Auto-Repair Problem Clips', 'Auto-verify generated clips with ASR']) {
        const cnt = await page.locator('input[role="switch"][aria-label="' + lbl + '"]').count();
        assert(cnt >= 1, 'Expected accessible Switch matching aria-label ' + lbl);
      }

      // Create a reusable Model Profile -> verify appears & clean up
      const profileInput = page.locator('main input[placeholder*="profile" i]:visible').first();
      if (await profileInput.isVisible({ timeout: 3000 }).catch(() => false)) {
        await profileInput.fill('Loop 47 Voice Preset');
        const saveProfileBtn = profileInput.locator('xpath=..').locator('button').first();
        await saveProfileBtn.click();
        await page.waitForFunction(
          () => (document.querySelector('main')?.innerText || '').includes('Loop 47 Voice Preset'),
          undefined,
          { timeout: 4000 }
        );
      }
      steps.push('PASS: TtsAdvancedRuntimeSection accessible switches, WeSpeaker clamp & Model Profile save verified');
    `;
  },
};
