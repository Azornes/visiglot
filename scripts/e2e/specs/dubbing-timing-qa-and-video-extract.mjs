/**
 * E2E spec: Deep interactive coverage for:
 *   - DubbingTimingAssistantModal (row switch, invalid timestamp role=alert guard,
 *     end<=start+100ms guard, +100/-100ms nudge, valid Apply updating subtitle table,
 *     waveform canvas present)
 *   - DubbingQualityReviewModal (filter/sort selects with ARIA labels, search empty-state
 *     disabling actions, prev/next cursor wraparound, Open row handoff)
 *   - VideoExtractDialog (empty state, supported formats, disabled load button, Escape close)
 */

export const spec = {
  name: 'dubbing-timing-qa-and-video-extract',
  description: 'DubbingTimingAssistant validation/nudge/apply, QualityReview filters/cursor & VideoExtract empty/Escape',
  preambleOptions: { seedHistory: false },
  buildBody() {
    return `
      await page.locator('[data-testid="sidebar-nav-subtitles"]').first().click();
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.locator('[data-testid="subtitles-open-file-btn"]').first().click();
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('#sub-row-2').waitFor({ state: 'visible', timeout: 5000 });

      // 1. VideoExtractDialog empty state, disabled submit & Escape close
      const videoBtn = page.locator('main button:visible').filter({ hasText: /Video \\(FFmpeg\\)/i }).first();
      await videoBtn.waitFor({ state: 'visible', timeout: 5000 });
      await videoBtn.click();
      await page.waitForFunction(
        () => /MKV, MP4, WebM/i.test(document.querySelector('main')?.innerText || ''),
        undefined,
        { timeout: 8000 }
      );
      const extractBtn = page.locator('main button:visible').filter({ hasText: /Load selected subtitles/i }).first();
      assert(await extractBtn.isDisabled(), 'Load selected subtitles must be disabled with no video selected');
      await page.keyboard.press('Escape');
      await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 6000 });
      steps.push('PASS: VideoExtractDialog empty state, disabled Load button & Escape close verified');

      // 2. DubbingTimingAssistantModal: switch row #2, invalid input alert, inverted range alert,
      //    nudge +/-100ms, manual Apply persists back to #sub-row-2
      await page.locator('[data-testid="subtitles-dubbing-toggle-btn"]').click();
      await page.locator('[data-testid="subtitles-dubbing-panel"]').waitFor({ state: 'visible', timeout: 5000 });

      const openQaMenu = async () => {
        const qaBtn = page.locator('[data-testid="subtitles-dubbing-panel"] button:visible').filter({ hasText: /^QA & Timing$/i }).first();
        await qaBtn.click();
      };

      await openQaMenu();
      await page.locator('[data-testid="subtitles-dubbing-panel"] button:visible').filter({ hasText: /^Timing$/i }).first().click();

      const timingDlg = page.locator('[role="dialog"]').first();
      await timingDlg.waitFor({ state: 'visible', timeout: 5000 });

      // Waveform canvas mounted
      const canvasCount = await timingDlg.locator('canvas').count();
      assert(canvasCount === 1, 'Expected waveform canvas in DubbingTimingAssistantModal');

      // Select row #2
      await timingDlg.locator('button').filter({ hasText: '#2' }).first().click();
      await page.waitForFunction(
        () => (document.querySelector('[role="dialog"]')?.innerText || '').includes('#2 ·'),
        undefined,
        { timeout: 4000 }
      );

      const inputs = timingDlg.locator('input[type="text"]');
      assert((await inputs.count()) === 2, 'Expected Start and End timestamp inputs');
      const startInput = inputs.nth(0);
      const endInput = inputs.nth(1);
      const applyBtn = timingDlg.locator('button').filter({ hasText: /^Apply$/i }).first();

      // Malformed timestamp triggers role="alert" error
      await startInput.fill('not-a-timestamp');
      await applyBtn.click();
      const alertEl = timingDlg.locator('[role="alert"]');
      await alertEl.waitFor({ state: 'visible', timeout: 4000 });
      const alertCls = (await alertEl.getAttribute('class')) || '';
      assert(alertCls.includes('c-errored'), 'Invalid timestamp alert must use error styling, got: ' + alertCls);

      // Too-short / inverted range (<= 100ms) triggers role="alert" error
      await startInput.fill('00:00:05,000');
      await endInput.fill('00:00:05,050');
      await applyBtn.click();
      await alertEl.waitFor({ state: 'visible', timeout: 4000 });

      // Valid manual apply -> role="status" success & update #sub-row-2
      await startInput.fill('00:00:02,100');
      await endInput.fill('00:00:04,600');
      await applyBtn.click();
      const statusEl = timingDlg.locator('[role="status"]');
      await statusEl.waitFor({ state: 'visible', timeout: 4000 });

      // Nudge +100 ms updates startInput to 00:00:02,200 (or 00:00:02.200)
      await timingDlg.locator('button').filter({ hasText: '+100 ms' }).first().click();
      await page.waitForFunction(() => {
        const inp = document.querySelector('[role="dialog"] input[type="text"]');
        return inp && /00:00:02[,.]200/.test(inp.value);
      }, undefined, { timeout: 4000 });

      // Nudge -100 ms restores 00:00:02,100
      await timingDlg.locator('button').filter({ hasText: '−100 ms' }).first().click();
      await page.waitForFunction(() => {
        const inp = document.querySelector('[role="dialog"] input[type="text"]');
        return inp && /00:00:02[,.]100/.test(inp.value);
      }, undefined, { timeout: 4000 });

      await page.keyboard.press('Escape');
      await timingDlg.waitFor({ state: 'hidden', timeout: 5000 });
      await page.waitForFunction(
        () => /00:00:02[,.]100/.test(document.querySelector('#sub-row-2')?.innerText || ''),
        undefined,
        { timeout: 5000 }
      );
      steps.push('PASS: DubbingTimingAssistantModal validation alert, nudge +/-100ms & apply to table verified');

      // 3. DubbingQualityReviewModal: filter/sort ARIA labels, empty search state,
      //    cursor wraparound & Open row handoff
      await openQaMenu();
      await page.locator('[data-testid="subtitles-dubbing-panel"] button:visible').filter({ hasText: /^Quality Review$/i }).first().click();
      const qaDlg = page.locator('[role="dialog"]').first();
      await qaDlg.waitFor({ state: 'visible', timeout: 5000 });

      const filterSel = qaDlg.locator('select[aria-label="Filter quality review issues"]');
      const sortSel = qaDlg.locator('select[aria-label="Sort quality review issues"]');
      await filterSel.waitFor({ state: 'visible', timeout: 4000 });
      await sortSel.waitFor({ state: 'visible', timeout: 4000 });

      // Confirm initial items exist (> 0) since demo subtitles have no generated audio
      const prevBtn = qaDlg.locator('button[aria-label="Previous issue"]');
      const nextBtn = qaDlg.locator('button[aria-label="Next issue"]');
      const initialCounter = await qaDlg.evaluate((el) => {
        const m = (el.innerText || '').match(/(\\d+)\\/(\\d+)/);
        return m ? { cur: Number(m[1]), total: Number(m[2]) } : null;
      });
      assert(initialCounter && initialCounter.total >= 2, 'Expected >=2 review items, got: ' + JSON.stringify(initialCounter));
      assert(initialCounter.cur === 1, 'Expected initial cursor 1, got ' + initialCounter.cur);

      // Wrap backwards from 1 -> total, then forwards -> 1
      await prevBtn.click();
      await page.waitForFunction((total) => {
        const m = (document.querySelector('[role="dialog"]')?.innerText || '').match(/(\\d+)\\/(\\d+)/);
        return m && Number(m[1]) === total;
      }, initialCounter.total, { timeout: 4000 });
      await nextBtn.click();
      await page.waitForFunction(() => {
        const m = (document.querySelector('[role="dialog"]')?.innerText || '').match(/(\\d+)\\/(\\d+)/);
        return m && Number(m[1]) === 1;
      }, undefined, { timeout: 4000 });

      // Exercise filter & sort options
      await sortSel.selectOption('row');
      await sortSel.selectOption('speaker');
      await sortSel.selectOption('severity');
      await filterSel.selectOption('not-ready');
      await filterSel.selectOption('errors');
      await filterSel.selectOption('all');

      // Search unmatched string -> EmptyState & 0/0 disables action buttons
      const searchInput = qaDlg.locator('input[type="search"]').first();
      await searchInput.fill('zzzz_no_matching_dub_issue');
      await page.waitForFunction(
        () => (document.querySelector('[role="dialog"]')?.innerText || '').includes('0/0'),
        undefined,
        { timeout: 4000 }
      );
      assert(await prevBtn.isDisabled(), 'Previous issue button must be disabled at 0/0');
      assert(await nextBtn.isDisabled(), 'Next issue button must be disabled at 0/0');
      const retryBtn = qaDlg.locator('button').filter({ hasText: /Retry repairable/i }).first();
      assert(await retryBtn.isDisabled(), 'Retry repairable button must be disabled at 0/0');

      // Clear search and test Open row handoff
      await searchInput.fill('');
      await page.waitForFunction(
        () => !(document.querySelector('[role="dialog"]')?.innerText || '').includes('0/0'),
        undefined,
        { timeout: 4000 }
      );
      await qaDlg.locator('button').filter({ hasText: /^Open row$/i }).first().click();
      await qaDlg.waitFor({ state: 'hidden', timeout: 5000 });
      steps.push('PASS: DubbingQualityReviewModal ARIA filters/sort, cursor wraparound, 0/0 empty guard & Open row verified');
    `;
  },
};
