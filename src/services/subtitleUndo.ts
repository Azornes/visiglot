import type { SubtitleEntry } from '../types/index.ts';

export interface SubtitleUndoState {
  past: SubtitleEntry[][];
  future: SubtitleEntry[][];
}

export const DEFAULT_SUBTITLE_UNDO_LIMIT = 40;

export function createSubtitleUndoState(): SubtitleUndoState {
  return { past: [], future: [] };
}

function cloneEntries(entries: readonly SubtitleEntry[]): SubtitleEntry[] {
  return entries.map((entry) => ({ ...entry }));
}

/**
 * Records a pre-mutation snapshot onto the undo stack and clears redo history.
 */
export function pushSubtitleUndoSnapshot(
  state: SubtitleUndoState,
  currentEntries: readonly SubtitleEntry[],
  maxDepth = DEFAULT_SUBTITLE_UNDO_LIMIT
): SubtitleUndoState {
  const nextPast = [...state.past, cloneEntries(currentEntries)];
  const trimmedPast =
    nextPast.length > maxDepth ? nextPast.slice(nextPast.length - maxDepth) : nextPast;
  return {
    past: trimmedPast,
    future: [],
  };
}

/**
 * Pops the latest snapshot from `past` and pushes `currentEntries` onto `future`.
 */
export function applySubtitleUndo(
  state: SubtitleUndoState,
  currentEntries: readonly SubtitleEntry[],
  maxDepth = DEFAULT_SUBTITLE_UNDO_LIMIT
): { state: SubtitleUndoState; entries: SubtitleEntry[] | null } {
  if (state.past.length === 0) {
    return { state, entries: null };
  }
  const previous = state.past[state.past.length - 1];
  const nextPast = state.past.slice(0, -1);
  const nextFuture = [cloneEntries(currentEntries), ...state.future].slice(0, maxDepth);
  return {
    state: { past: nextPast, future: nextFuture },
    entries: cloneEntries(previous),
  };
}

/**
 * Pops the next snapshot from `future` and pushes `currentEntries` onto `past`.
 */
export function applySubtitleRedo(
  state: SubtitleUndoState,
  currentEntries: readonly SubtitleEntry[],
  maxDepth = DEFAULT_SUBTITLE_UNDO_LIMIT
): { state: SubtitleUndoState; entries: SubtitleEntry[] | null } {
  if (state.future.length === 0) {
    return { state, entries: null };
  }
  const next = state.future[0];
  const nextFuture = state.future.slice(1);
  const nextPast = [...state.past, cloneEntries(currentEntries)];
  const trimmedPast =
    nextPast.length > maxDepth ? nextPast.slice(nextPast.length - maxDepth) : nextPast;
  return {
    state: { past: trimmedPast, future: nextFuture },
    entries: cloneEntries(next),
  };
}
