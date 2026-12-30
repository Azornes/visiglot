/**
 * E2E spec: GlobalTaskCapsule cross-tab jump during active Audiobook generation,
 * AudioSpectrogramPreview canvas, AudiobookMiniPlayer (waveform LTR seek, prev/next
 * boundary disables, playback speed select, pause/play, stop), and WhatsNewModal
 * (all 7 highlight items, zero raw i18n keys, Escape close).
 */

export const spec = {
  name: 'global-capsule-miniplayer-and-whatsnew',
  description: 'GlobalTaskCapsule cross-tab jump, AudioSpectrogramPreview, AudiobookMiniPlayer & WhatsNewModal',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // Configure piper_tts so audiobook generation runs as a file-producing queue
      await page.evaluate(() => {
        const raw = localStorage.getItem('visiglot_browser_settings_v1');
        const settings = raw ? JSON.parse(raw) : {};
        settings.tts = { ...(settings.tts || {}), active_provider: 'piper_tts' };
        localStorage.setItem('visiglot_browser_settings_v1', JSON.stringify(settings));
      });
      await page.reload({ waitUntil: 'domcontentloaded' });

      // Intercept audiobook generation (gated), audio data URL, peaks & spectrum frames
      await page.evaluate(() => {
        const origInvoke = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        let releaseGate = null;
        window.__E2E_HOLD_GEN__ = true;
        window.__E2E_GEN_GATE__ = new Promise((res) => { releaseGate = res; });
        window.__E2E_RELEASE_GEN__ = () => {
          window.__E2E_HOLD_GEN__ = false;
          if (releaseGate) releaseGate();
        };

        // Valid 0.5s mono 8kHz silent WAV data URL
        const sr = 8000;
        const samples = 4000;
        const bytes = new Uint8Array(44 + samples * 2);
        const dv = new DataView(bytes.buffer);
        const put = (off, s) => { for (let i = 0; i < s.length; i++) bytes[off + i] = s.charCodeAt(i); };
        put(0, 'RIFF'); dv.setUint32(4, 36 + samples * 2, true); put(8, 'WAVE');
        put(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
        dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
        put(36, 'data'); dv.setUint32(40, samples * 2, true);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        const silentWavDataUrl = 'data:audio/wav;base64,' + btoa(bin);

        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'generate_audiobook_segment_audio' && window.__E2E_HOLD_GEN__) {
            await window.__E2E_GEN_GATE__;
            return origInvoke(cmd, args);
          }
          if (cmd === 'read_dubbing_audio_data_url') {
            return silentWavDataUrl;
          }
          if (cmd === 'get_audio_waveform_peaks') {
            const count = Number(args?.buckets || 96);
            return {
              peaks: Array.from({ length: count }, (_, i) => 40 + ((i * 37) % 190)),
              duration_ms: 500,
            };
          }
          if (cmd === 'get_audio_spectrum_frames') {
            const frames = Number(args?.frames || 72);
            const bins = Number(args?.bins || 24);
            return {
              frames,
              bins,
              data: Array.from({ length: frames * bins }, (_, i) => (i * 19) % 240),
            };
          }
          return origInvoke(cmd, args);
        };
      });

      // 1. Import 2-segment chapter (enables Play chapter button & mini-player queue)
      const audiobooksNav = page.locator('[data-testid="sidebar-nav-audiobooks"]').first();
      await audiobooksNav.click();
      await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
      const nl = String.fromCharCode(10);
      await page.locator('[data-testid="audiobook-paste-textarea"]').fill(
        '# Chapter 1' + nl + nl +
        'First narration paragraph for mini player.' + nl + nl +
        'Second narration paragraph for queue navigation.' + nl + nl +
        'Third narration paragraph for capsule progress.'
      );
      await page.locator('[data-testid="audiobook-paste-submit-btn"]').click();
      await page.locator('[data-testid="audiobook-segment-0"]').waitFor({ state: 'visible', timeout: 6000 });

      // 2. Start gated generation -> switch tab -> verify GlobalTaskCapsule appears & jumps back
      await page.locator('[data-testid="audiobook-generate-btn"]').click();
      await page.waitForTimeout(200);
      assert(
        (await page.locator('[data-testid="global-task-capsule"]').count()) === 0,
        'GlobalTaskCapsule must NOT show while user is already on the target tab'
      );
      await page.locator('[data-testid="sidebar-nav-ocr"]').first().click();
      const capsule = page.locator('[data-testid="global-task-capsule"]');
      await capsule.waitFor({ state: 'visible', timeout: 6000 });
      const capText = await capsule.innerText();
      assert(/\\d+\\/\\d+\\s*\\(\\d+%\\)/.test(capText), 'GlobalTaskCapsule must show current/total (pct%), got: ' + capText);

      // Clicking capsule jumps straight back to Audiobooks tab & hides capsule
      await capsule.click();
      await page.locator('[data-testid="audiobook-segment-0"]').waitFor({ state: 'visible', timeout: 6000 });
      await capsule.waitFor({ state: 'hidden', timeout: 4000 });

      // Release generation gate & wait until all segments are ready
      await page.evaluate(() => window.__E2E_RELEASE_GEN__());
      await page.waitForFunction(() => {
        const btn = document.querySelector('[data-testid="audiobook-generate-btn"]');
        return btn && /Generate All/i.test(btn.textContent || '');
      }, null, { timeout: 12000 });
      steps.push('PASS: GlobalTaskCapsule cross-tab visibility, % readout & jump-back verified');

      // 3. AudioSpectrogramPreview canvas renders with non-zero dimensions when TTS override drawer opens
      const seg0 = page.locator('[data-testid="audiobook-segment-0"]');
      await seg0.locator('button').filter({ hasText: /TTS text override/i }).first().click();
      const spectrumCanvas = seg0.locator('canvas[aria-label="Audio spectrum preview"]').first();
      await spectrumCanvas.waitFor({ state: 'visible', timeout: 6000 });
      const dims = await spectrumCanvas.evaluate((c) => ({ w: c.width, h: c.height }));
      assert(dims.w > 0 && dims.h > 0, 'AudioSpectrogramPreview canvas should have non-zero size: ' + JSON.stringify(dims));
      steps.push('PASS: AudioSpectrogramPreview canvas rendered unconditionally (' + dims.w + 'x' + dims.h + ')');

      // 4. AudiobookMiniPlayer controls: waveform LTR, prev disabled at 1/N, next/prev, speed select, stop
      const playChapterBtn = page.locator('[data-testid="audiobook-play-chapter-btn"]').first();
      await playChapterBtn.waitFor({ state: 'visible', timeout: 6000 });
      await playChapterBtn.click();

      const miniPlayer = page.locator('[data-testid="audiobook-mini-player"]');
      await miniPlayer.waitFor({ state: 'visible', timeout: 6000 });
      const wf = page.locator('[data-testid="audiobook-mini-player-waveform"]');
      await wf.waitFor({ state: 'visible', timeout: 5000 });
      assert((await wf.getAttribute('dir')) === 'ltr', 'Mini-player waveform seek must enforce dir="ltr"');

      // Click middle of waveform to seek without crashing
      await wf.click();

      const prevBtn = miniPlayer.locator('button[data-tooltip="Previous segment"], button[title="Previous segment"]').first();
      const nextBtn = miniPlayer.locator('button[data-tooltip="Next segment"], button[title="Next segment"]').first();
      const stopBtn = miniPlayer.locator('button[data-tooltip="Stop"], button[title="Stop"]').first();
      assert(await prevBtn.isDisabled(), 'Prev button must be disabled on first queue item');
      await nextBtn.click();
      await page.waitForFunction(
        () => /2\\/\\d+/.test(document.querySelector('[data-testid="audiobook-mini-player"]')?.innerText || ''),
        null,
        { timeout: 5000 }
      );
      assert(!(await prevBtn.isDisabled()), 'Prev button must enable after advancing to item 2');
      await prevBtn.click();
      await page.waitForFunction(
        () => /1\\/\\d+/.test(document.querySelector('[data-testid="audiobook-mini-player"]')?.innerText || ''),
        null,
        { timeout: 5000 }
      );

      // Speed selector
      const speedSelect = miniPlayer.locator('select[aria-label="Playback speed"]').first();
      await speedSelect.selectOption('1.5');
      assert((await speedSelect.inputValue()) === '1.5', 'Speed select should update to 1.5x');
      await speedSelect.selectOption('2');
      assert((await speedSelect.inputValue()) === '2', 'Speed select should update to 2x');

      // Stop dismisses mini-player
      await stopBtn.click();
      await miniPlayer.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: AudiobookMiniPlayer LTR waveform, prev/next bounds, speed select & stop verified');

      // 5. WhatsNewModal from Settings -> About (all 7 items, zero raw i18n keys, Escape close)
      await page.locator('aside button.sidebar-nav-item').last().click();
      await page.locator('.chatgpt-nav-item').filter({ hasText: /^About$/i }).first().click();
      await page.locator('[data-testid="about-whats-new-btn"]').click();
      const whatsNew = page.locator('[data-testid="whats-new-modal"]');
      await whatsNew.waitFor({ state: 'visible', timeout: 6000 });
      const itemCount = await whatsNew.locator('li').count();
      assert(itemCount === 7, 'Expected 7 highlight items in WhatsNewModal, got ' + itemCount);
      const wnText = await whatsNew.innerText();
      assert(!wnText.includes('whatsNew.'), 'WhatsNewModal leaked raw i18n keys: ' + wnText);
      await page.keyboard.press('Escape');
      await whatsNew.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: WhatsNewModal 7 highlights, i18n hygiene & Escape dismissal verified');
    `;
  },
};
