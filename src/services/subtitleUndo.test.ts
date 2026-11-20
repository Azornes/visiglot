import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSubtitleUndoState,
  pushSubtitleUndoSnapshot,
  applySubtitleUndo,
  applySubtitleRedo,
} from './subtitleUndo.ts';
import type { SubtitleEntry } from '../types/index.ts';

function row(text: string): SubtitleEntry[] {
  return [
    {
      index: 1,
      start_time: '00:00:01,000',
      end_time: '00:00:03,000',
      start_ms: 1000,
      end_ms: 3000,
      original_text: 'Source',
      translated_text: text,
      is_translated: Boolean(text),
      is_edited: false,
      open_style: '',
      close_style: '',
      style_name: 'Default',
    },
  ];
}

test('subtitle undo/redo round-trips cleanly and clears redo after new edit', () => {
  let undoState = createSubtitleUndoState();
  let current = row('v1');

  undoState = pushSubtitleUndoSnapshot(undoState, current);
  current = row('v2');

  undoState = pushSubtitleUndoSnapshot(undoState, current);
  current = row('v3');

  const u1 = applySubtitleUndo(undoState, current);
  assert.equal(u1.entries?.[0].translated_text, 'v2');
  undoState = u1.state;
  current = u1.entries!;

  const r1 = applySubtitleRedo(undoState, current);
  assert.equal(r1.entries?.[0].translated_text, 'v3');
  undoState = r1.state;
  current = r1.entries!;

  const u2 = applySubtitleUndo(undoState, current);
  undoState = u2.state;
  current = u2.entries!;

  // New mutation should clear redo branch
  undoState = pushSubtitleUndoSnapshot(undoState, current);
  current = row('v2-branch');
  assert.equal(undoState.future.length, 0);
  assert.equal(applySubtitleRedo(undoState, current).entries, null);
});

test('pushSubtitleUndoSnapshot respects maxDepth cap', () => {
  let undoState = createSubtitleUndoState();
  for (let i = 0; i < 6; i++) {
    undoState = pushSubtitleUndoSnapshot(undoState, row(`v${i}`), 3);
  }
  assert.equal(undoState.past.length, 3);
  assert.equal(undoState.past[0][0].translated_text, 'v3');
});
