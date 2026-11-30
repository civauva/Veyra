import { useCallback, useEffect, useRef, useState } from "react";

import { api, ApiError } from "../api/client";
import type { TopologyCatalog } from "../api/types";

/** The edit copy of the catalog with what came before and after it, for Undo and Redo. */
interface History {
  /** The copies before each change, oldest first. */
  past: TopologyCatalog[];
  /** The copy now. */
  present: TopologyCatalog;
  /** The copies an Undo stepped back from, the next first. */
  future: TopologyCatalog[];
}

/** What {@link useTopologyEdit} gives the map. */
export interface TopologyEdit {
  /** Whether edit mode is on: the catalog was read and the copy is being edited. */
  editing: boolean;
  /** Whether the catalog is being read to start editing. */
  starting: boolean;
  /** Whether Save is writing the copy. */
  saving: boolean;
  /** Why reading or saving failed, as the server's problem title says it, or null. */
  error: string | null;
  /** The edit copy, or null outside edit mode. */
  draft: TopologyCatalog | null;
  /** How many changes the copy has over the catalog as read; Undo takes them back one at a time. */
  changes: number;
  /** Whether there is a change to undo. */
  canUndo: boolean;
  /** Whether there is an undone change to redo. */
  canRedo: boolean;
  /** Reads the catalog and starts editing a copy of it. */
  start: () => void;
  /** Replaces the copy with a changed one, and keeps the one before for Undo. */
  change: (next: TopologyCatalog) => void;
  /** Steps back one change. */
  undo: () => void;
  /** Steps forward one undone change. */
  redo: () => void;
  /** Writes the whole copy for everyone; when it is saved, leaves edit mode. Answers whether it was saved. */
  save: () => Promise<boolean>;
  /** Leaves edit mode and drops the copy. */
  stop: () => void;
}

/**
 * Edit mode's copy of the topology catalog (ADR 0043, "Managing it by hand"): entering reads the catalog as saved,
 * every action replaces the copy and keeps the one before on an undo stack, Save writes the whole copy at once and
 * then reads the map again, and Cancel drops it. Nothing reaches the server before Save.
 *
 * @param onSaved - Reads the map again after a save, so it shows the catalog as the server applied it.
 * @returns The copy and what changes it.
 */
export function useTopologyEdit(onSaved: () => void): TopologyEdit {
  const [history, setHistory] = useState<History | null>(null);
  const [starting, setStarting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reading = useRef<AbortController | null>(null);

  useEffect(() => () => reading.current?.abort(), []);

  const start = useCallback(() => {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    setStarting(true);
    setError(null);

    api.topologyCatalog(controller.signal).then(
      (catalog) => {
        if (!controller.signal.aborted) {
          setHistory({ past: [], present: catalog, future: [] });
          setStarting(false);
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(`The topology could not be read for editing: ${messageOf(failure)}`);
          setStarting(false);
        }
      },
    );
  }, []);

  const change = useCallback((next: TopologyCatalog) => {
    setError(null);
    setHistory((now) => (now ? { past: [...now.past, now.present], present: next, future: [] } : now));
  }, []);

  const undo = useCallback(() => {
    setHistory((now) => {
      const previous = now?.past.at(-1);

      return now && previous
        ? { past: now.past.slice(0, -1), present: previous, future: [now.present, ...now.future] }
        : now;
    });
  }, []);

  const redo = useCallback(() => {
    setHistory((now) => {
      const next = now?.future[0];

      return now && next ? { past: [...now.past, now.present], present: next, future: now.future.slice(1) } : now;
    });
  }, []);

  const stop = useCallback(() => {
    reading.current?.abort();
    setHistory(null);
    setStarting(false);
    setError(null);
  }, []);

  const draft = history?.present ?? null;
  const save = useCallback(async () => {
    if (!draft) {
      return false;
    }

    setSaving(true);
    setError(null);

    try {
      await api.saveTopologyCatalog(draft);
      setHistory(null);
      onSaved();

      return true;
    } catch (failure) {
      setError(messageOf(failure));

      return false;
    } finally {
      setSaving(false);
    }
  }, [draft, onSaved]);

  return {
    editing: history !== null,
    starting,
    saving,
    error,
    draft,
    changes: history?.past.length ?? 0,
    canUndo: (history?.past.length ?? 0) > 0,
    canRedo: (history?.future.length ?? 0) > 0,
    start,
    change,
    undo,
    redo,
    save,
    stop,
  };
}

/** A failure in words: the server's problem title for a refused write. */
function messageOf(failure: unknown): string {
  if (failure instanceof ApiError || failure instanceof Error) {
    return failure.message;
  }

  return String(failure);
}

/** The widths at which the map is not edited: a phone's. */
const narrowQuery = "(max-width: 719px)";

/**
 * Whether the screen is a phone's, where the map is read only (VEY-125): dragging and connecting blocks needs room.
 * Without `matchMedia`, as in tests, the screen counts as wide.
 *
 * @returns True on a phone.
 */
export function useNarrowScreen(): boolean {
  const [narrow, setNarrow] = useState(
    () => typeof window.matchMedia === "function" && window.matchMedia(narrowQuery).matches,
  );

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return undefined;
    }

    const list = window.matchMedia(narrowQuery);
    const onChange = () => setNarrow(list.matches);
    list.addEventListener("change", onChange);

    return () => list.removeEventListener("change", onChange);
  }, []);

  return narrow;
}
