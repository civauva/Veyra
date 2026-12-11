import { useCallback, useState } from "react";

import type { TopologyMapDocument } from "../api/types";

/** How many steps Undo goes back at most, so a long session does not keep every drag. */
const mostSteps = 100;

/** A draft of a topology map being edited, with its history. */
export interface Draft {
  /** The draft now, or null while nothing is being edited. */
  map: TopologyMapDocument | null;
  /** Whether the draft differs from the map it started from. */
  dirty: boolean;
  /** Whether there is a step to undo. */
  canUndo: boolean;
  /** Whether there is an undone step to redo. */
  canRedo: boolean;
  /** Starts editing a map, or stops with null. */
  start: (map: TopologyMapDocument | null) => void;
  /** Makes a change as one step of the history. */
  change: (next: (map: TopologyMapDocument) => TopologyMapDocument) => void;
  /** Goes back a step. */
  undo: () => void;
  /** Goes forward a step undone. */
  redo: () => void;
}

/** The draft's state: where it started, its steps back, now, and steps undone. */
interface History {
  origin: TopologyMapDocument | null;
  past: TopologyMapDocument[];
  now: TopologyMapDocument | null;
  future: TopologyMapDocument[];
}

/**
 * The draft of a topology map in edit mode (ADR 0078): every change is a step Undo takes back and Redo puts again,
 * and nothing reaches the server until Save sends the whole map with the version it was read at.
 *
 * @returns The draft and its actions.
 */
export function useDraft(): Draft {
  const [history, setHistory] = useState<History>({ origin: null, past: [], now: null, future: [] });

  const start = useCallback((map: TopologyMapDocument | null) => {
    setHistory({ origin: map, past: [], now: map, future: [] });
  }, []);

  const change = useCallback((next: (map: TopologyMapDocument) => TopologyMapDocument) => {
    setHistory((before) => {
      if (!before.now) {
        return before;
      }

      const after = next(before.now);

      return after === before.now
        ? before
        : { ...before, past: [...before.past, before.now].slice(-mostSteps), now: after, future: [] };
    });
  }, []);

  const undo = useCallback(() => {
    setHistory((before) => {
      const previous = before.past.at(-1);

      return previous && before.now
        ? { ...before, past: before.past.slice(0, -1), now: previous, future: [before.now, ...before.future] }
        : before;
    });
  }, []);

  const redo = useCallback(() => {
    setHistory((before) => {
      const [next, ...rest] = before.future;

      return next && before.now ? { ...before, past: [...before.past, before.now], now: next, future: rest } : before;
    });
  }, []);

  return {
    map: history.now,
    // Every change makes a new map and Undo gives back the very one before, so the draft is unchanged exactly when it
    // is the map it started from: no need to compare the maps field by field on every render.
    dirty: history.now !== null && history.now !== history.origin,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    start,
    change,
    undo,
    redo,
  };
}
