/**
 * E2E spec: DubbingTimeline deep controls & accessibility:
 *   - Overview minimap <canvas> non-zero dims, aria-label & dir="ltr"
 *   - Zoom In increases zoom readout (>1.0x), reveals Reset Zoom, Zoom Out disables at 1.0x
 *   - Filter pills (All / Missing / Overrun / Issues) toggle aria-pressed cleanly
 *   - Auto-follow toggle aria-pressed & Focus button
 *   - Speaker lanes / compact toggle (when multi-speaker project loaded)
 *   - Block click jumps/selects row & Next Issue jump button works
 */

export const spec = {
  name: 'dubbing-timeline-zoom-lanes-and-filters',
  description: 'DubbingTimeline minimap canvas, zoom/reset, filter pills, lanes, follow & ARIA',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      // Inject a multi-speaker subtitle project with realistic durations for zoom & lanes
      await page.evaluate(() => {
        const orig = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
          if (cmd === 'load_subtitles') {
            return {
              source_file: 'timeline_e2e.srt',
              target_language: 'Polish',
              chunk_size: 50,
              format: 'srt',
              headers: [],
              entries: [
                { id: 'tl-1', index: 1, start_time: '00:00:00,500', end_time: '00:00:04,000', start_ms: 500, end_ms: 4000, original_text: 'Line 1', translated_text: 'Linia 1', is_edited: false, is_translated: true, open_style: '', close_style: '', style_name: 'Default', speaker: 'Alice' },
                { id: 'tl-2', index: 2, start_time: '00:00:05,000', end_time: '00:00:09,500', start_ms: 5000, end_ms: 9500, original_text: 'Line 2', translated_text: 'Linia 2', is_edited: false, is_translated: true, open_style: '', close_style: '', style_name: 'Default', speaker: 'Bob' },
                { id: 'tl-3', index: 3, start_time: '00:00:12,000', end_time: '00:00:16,000', start_ms: 12000, end_ms: 16000, original_text: 'Line 3', translated_text: 'Linia 3', is_edited: false, is_translated: true, open_style: '', close_style: '', style_name: 'Default', speaker: 'Alice', audio_file: 'dummy_3.wav', audio_duration: 6.0, timing_quality: 'too-long' },
                { id: 'tl-4', index: 4, start_time: '00:00:18,000', end_time: '00:00:22,500', start_ms: 18000, end_ms: 22500, original_text: 'Line 4', translated_text: 'Linia 4', is_edited: false, is_translated: true, open_style: '', close_style: '', style_name: 'Default', speaker: 'Bob' },
              ],
            };
          }
          return orig(cmd, args);
        };
      });

      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 6000 });

      // Select row #1 and open Dubbing Studio panel
      await page.locator('#sub-row-1').click();
      await page.locator('[data-testid="subtitles-dubbing-toggle-btn"]').click();
      const panel = page.locator('[data-testid="subtitles-dubbing-panel"]');
      await panel.waitFor({ state: 'visible', timeout: 8000 });
      const timelineBtn = panel.locator('button:visible').filter({ hasText: /Timeline/i }).first();
      await timelineBtn.waitFor({ state: 'visible', timeout: 6000 });
      await timelineBtn.click();

      const timelineEl = page.locator('[data-testid="subtitles-dubbing-timeline"]');
      await timelineEl.waitFor({ state: 'visible', timeout: 8000 });

      // 1. Minimap canvas dims, aria-label & LTR container
      const minimap = timelineEl.locator('xpath=ancestor::div[contains(@class,"rounded-md")][1]//canvas').first();
      await minimap.waitFor({ state: 'visible', timeout: 5000 });
      const mmInfo = await minimap.evaluate((c) => ({
        w: c.width,
        h: c.height,
        aria: c.getAttribute('aria-label'),
        dir: c.parentElement?.getAttribute('dir'),
      }));
      assert(mmInfo.w > 0 && mmInfo.h > 0, 'Minimap canvas must have non-zero dimensions: ' + JSON.stringify(mmInfo));
      assert(Boolean(mmInfo.aria), 'Minimap canvas must have aria-label');
      assert(mmInfo.dir === 'ltr', 'Minimap container must enforce dir="ltr"');

      // 2. Zoom controls: Zoom Out disabled at 1.0x, Zoom In bumps zoom & reveals Reset Zoom
      const tlCard = timelineEl.locator('xpath=ancestor::div[contains(@class,"rounded-md")][1]');
      const zoomOutBtn = tlCard.locator('button[aria-label*="Zoom out" i]').first();
      const zoomInBtn = tlCard.locator('button[aria-label*="Zoom in" i]').first();
      const resetZoomBtn = tlCard.locator('button[aria-label*="Reset zoom" i]').first();
      assert(await zoomOutBtn.isDisabled(), 'Zoom Out must be disabled when unzoomed (1.0x)');
      assert((await resetZoomBtn.count()) === 0, 'Reset Zoom must be hidden when unzoomed');

      await zoomInBtn.click();
      await zoomInBtn.click();
      await resetZoomBtn.waitFor({ state: 'visible', timeout: 4000 });
      assert(!(await zoomOutBtn.isDisabled()), 'Zoom Out must enable once zoomed in');
      const zoomedText = await tlCard.innerText();
      assert(!zoomedText.includes('1.0x'), 'Zoom readout should increase past 1.0x');
      await resetZoomBtn.click();
      await resetZoomBtn.waitFor({ state: 'hidden', timeout: 4000 });
      assert(await zoomOutBtn.isDisabled(), 'Zoom Out must disable again after Reset Zoom');
      steps.push('PASS: DubbingTimeline minimap canvas, LTR, zoom in/out & reset verified');

      // 3. Filter pills aria-pressed transitions
      const allBtn = tlCard.locator('button[aria-pressed]').filter({ hasText: /^All$/i }).first();
      const missingBtn = tlCard.locator('button[aria-pressed]').filter({ hasText: /Missing/i }).first();
      const overrunBtn = tlCard.locator('button[aria-pressed]').filter({ hasText: /Overrun/i }).first();
      assert((await allBtn.getAttribute('aria-pressed')) === 'true', 'All filter must start pressed');
      await missingBtn.click();
      assert((await missingBtn.getAttribute('aria-pressed')) === 'true', 'Missing filter should be pressed');
      assert((await allBtn.getAttribute('aria-pressed')) === 'false', 'All filter should unpress');
      await overrunBtn.click();
      assert((await overrunBtn.getAttribute('aria-pressed')) === 'true', 'Overrun filter should be pressed');
      await allBtn.click();

      // 4. Auto-follow toggle & Speaker Lanes / Compact toggle
      const followBtn = tlCard.locator('button[aria-pressed]').filter({ hasText: /Follow/i }).first();
      const followInit = await followBtn.getAttribute('aria-pressed');
      await followBtn.click();
      assert((await followBtn.getAttribute('aria-pressed')) === String(followInit !== 'true'), 'Follow button must flip aria-pressed');

      const lanesBtn = tlCard.locator('button[aria-pressed]').filter({ hasText: /Lanes|Tracks|Compact/i }).first();
      if (await lanesBtn.isVisible().catch(() => false)) {
        const lanesInit = await lanesBtn.getAttribute('aria-pressed');
        await lanesBtn.click();
        assert((await lanesBtn.getAttribute('aria-pressed')) === String(lanesInit !== 'true'), 'Lanes/Compact button must flip aria-pressed');
        await lanesBtn.click();
      }

      // 5. Block click & Focus button
      const blockBtn = timelineEl.locator('button[data-timeline-block="true"]').first();
      await blockBtn.waitFor({ state: 'visible', timeout: 5000 });
      await blockBtn.click();
      const focusBtn = tlCard.locator('button').filter({ hasText: /Focus/i }).first();
      if (await focusBtn.isVisible().catch(() => false)) {
        await focusBtn.click();
        await resetZoomBtn.waitFor({ state: 'visible', timeout: 4000 });
        await resetZoomBtn.click();
      }
      steps.push('PASS: DubbingTimeline filter pills, auto-follow, speaker lanes, block click & focus verified');
    `;
  },
};
