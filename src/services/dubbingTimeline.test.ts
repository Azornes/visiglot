import assert from 'node:assert/strict';
import test from 'node:test';
import type { SubtitleEntry } from '../types/index.ts';
import { computeTimelineTrackLayout } from './dubbingQueue.ts';
import {
  buildTimelineRichBlocks,
  computeFitWindowForBlock,
  computeMinimapBuckets,
  computeTimelineRulerTicks,
  computeZoomWindowAroundAnchor,
  filterBlocksInWindow,
  filterBoundaryMarkersInWindow,
  formatTimelineClock,
  groupTimelineBySpeaker,
  matchesTimelineFilter,
  snapTimeToBoundary,
} from './dubbingTimeline.ts';

function makeEntry(overrides: Partial<SubtitleEntry> = {}): SubtitleEntry {
  return {
    id: 'subtitle-1',
    index: 1,
    start_time: '00:00:01,000',
    end_time: '00:00:03,000',
    start_ms: 1000,
    end_ms: 3000,
    original_text: 'Hello world',
    translated_text: 'Witaj świecie',
    is_edited: false,
    is_translated: true,
    open_style: '',
    close_style: '',
    style_name: 'Default',
    ...overrides,
  };
}

test('formatTimelineClock formats MM:SS, H:MM:SS, and tenths', () => {
  assert.equal(formatTimelineClock(0), '00:00');
  assert.equal(formatTimelineClock(65.2), '01:05');
  assert.equal(formatTimelineClock(65.2, true), '01:05.2');
  assert.equal(formatTimelineClock(3661), '1:01:01');
});

test('buildTimelineRichBlocks covers >120 blocks and classifies status & overrun', () => {
  const entries: SubtitleEntry[] = Array.from({ length: 294 }, (_, i) =>
    makeEntry({
      id: `s-${i + 1}`,
      index: i + 1,
      speaker: i % 2 === 0 ? 'Alice' : 'Bob',
      start_ms: i * 4000,
      end_ms: i * 4000 + 2500,
      audio_file: i === 0 ? 'ok.mp3' : i === 1 ? 'over.mp3' : undefined,
      audio_duration: i === 0 ? 2.1 : i === 1 ? 3.8 : undefined,
      timing_quality: i === 1 ? 'too-long' : i === 0 ? 'fits' : undefined,
    })
  );

  const layout = computeTimelineTrackLayout(entries);
  const rich = buildTimelineRichBlocks(layout.blocks, entries);

  assert.equal(rich.length, 294);
  assert.equal(rich[0].status, 'ok');
  assert.equal(rich[1].status, 'error');
  assert.equal(rich[1].overrunSec, 1.3);
  assert.equal(rich[1].audioEndSec, 7.8);
  assert.equal(rich[293].status, 'missing');
  assert.equal(matchesTimelineFilter(rich[1], 'overrun'), true);
  assert.equal(matchesTimelineFilter(rich[2], 'missing'), true);
  assert.equal(matchesTimelineFilter(rich[0], 'issues'), false);

  const lanes = groupTimelineBySpeaker(rich);
  assert.equal(lanes.length, 2);
  assert.equal(lanes[0].speaker, 'Alice');
  assert.equal(lanes[1].speaker, 'Bob');
  assert.equal(lanes[0].blocks.length, 147);
});

test('computeMinimapBuckets aggregates full project without truncation', () => {
  const entries = [
    makeEntry({ id: 's1', index: 1, start_ms: 0, end_ms: 2000, audio_file: 'a.mp3', audio_duration: 1.5 }),
    makeEntry({ id: 's2', index: 2, start_ms: 98000, end_ms: 100000, dub_status: 'failed', dub_error: 'err' }),
  ];
  const layout = computeTimelineTrackLayout(entries);
  const rich = buildTimelineRichBlocks(layout.blocks, entries);
  const buckets = computeMinimapBuckets(rich, layout.totalDurationSec, 100, new Set([2]), 1);

  assert.equal(buckets[0].hasBlock, true);
  assert.equal(buckets[0].status, 'ok');
  assert.equal(buckets[0].hasPlaying, true);
  assert.equal(buckets[99].hasBlock, true);
  assert.equal(buckets[99].status, 'error');
  assert.equal(buckets[99].hasSelected, true);
});

test('viewport zoom, window filtering, ruler ticks, and fit window behave consistently', () => {
  const zoomed = computeZoomWindowAroundAnchor({
    totalDurationSec: 1000,
    currentStartSec: 0,
    currentSpanSec: 1000,
    targetSpanSec: 100,
    anchorRatio: 0.5,
  });
  assert.equal(zoomed.startSec, 450);
  assert.equal(zoomed.spanSec, 100);

  const ticks = computeTimelineRulerTicks(0, 120, 800);
  assert.ok(ticks.some((tick) => tick.major && tick.label === '01:00'));

  const entries = [
    makeEntry({ id: 'a', index: 1, start_ms: 10000, end_ms: 12000 }),
    makeEntry({ id: 'b', index: 2, start_ms: 50000, end_ms: 53000 }),
    makeEntry({ id: 'c', index: 3, start_ms: 90000, end_ms: 92000 }),
  ];
  const rich = buildTimelineRichBlocks(computeTimelineTrackLayout(entries).blocks, entries);
  const visible = filterBlocksInWindow(rich, 45, 60);
  assert.deepEqual(
    visible.map((b) => b.index),
    [2]
  );

  const fit = computeFitWindowForBlock(rich[1], 120);
  assert.ok(fit.startSec <= 50 && fit.startSec + fit.spanSec >= 53);

  const qaMap = new Map([[1, [{ rowIndex: 1, kind: 'cps_high' as const, severity: 'warning' as const, detail: '25 cps' }]]]);
  const qaRich = buildTimelineRichBlocks(
    computeTimelineTrackLayout([makeEntry({ id: 'qa1', index: 1, audio_file: 'x.mp3', audio_duration: 1.5 })]).blocks,
    [makeEntry({ id: 'qa1', index: 1, audio_file: 'x.mp3', audio_duration: 1.5 })],
    qaMap
  );
  assert.equal(qaRich[0].status, 'warning');
  assert.equal(qaRich[0].qaIssueCount, 1);
});

test('filterBoundaryMarkersInWindow and snapTimeToBoundary handle silences and scene cuts', () => {
  const boundaries = {
    file_path: 'movie.mp4',
    silences: [
      { time_sec: 1.5, duration_sec: 1.2, kind: 'silence' as const },
      { time_sec: 50.0, duration_sec: 2.0, kind: 'silence' as const },
    ],
    scenes: [
      { time_sec: 4.0, kind: 'scene' as const },
      { time_sec: 75.0, kind: 'scene' as const },
    ],
  };

  const visible = filterBoundaryMarkersInWindow(boundaries, 0, 10);
  assert.equal(visible.silences.length, 1);
  assert.equal(visible.silences[0].startSec, 1.5);
  assert.equal(visible.silences[0].endSec, 2.7);
  assert.deepEqual(visible.scenes, [4.0]);

  assert.equal(snapTimeToBoundary(2.62, boundaries, 0.15), 2.7);
  assert.equal(snapTimeToBoundary(4.09, boundaries, 0.15), 4.0);
  assert.equal(snapTimeToBoundary(3.4, boundaries, 0.15), 3.4);
  assert.equal(snapTimeToBoundary(2.62, null, 0.15), 2.62);
});
