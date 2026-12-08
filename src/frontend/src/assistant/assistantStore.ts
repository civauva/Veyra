import { useEffect, useSyncExternalStore } from "react";

import { emptyLimits, type AssistantEntry, type Limits } from "./entry";

/*
 * The Assistant's state, shared by the top bar's icon, the panel, and the marks on the page (ADR 0070). It lives
 * outside React's tree, as the view choice does, so a look's shell and the screen inside it read the same state
 * without a provider between them.
 */

/** The page the Assistant explains: its entry, the data its screen holds, and the thing it is about. */
export interface AssistantPage {
  /** The page's entry. */
  entry: AssistantEntry<unknown>;
  /** The data the screen holds; null while it is read. */
  data: unknown;
  /** The thing's ID, `kind:environment:name`, for its limits and related things; null for a page about no thing. */
  thing: string | null;
}

/** The Assistant's state. */
export interface AssistantState {
  /** Whether the panel is open. */
  open: boolean;
  /** Whether the parts' numbers and the figures' tags show on the page. */
  marks: boolean;
  /** The part whose note is open, or null. */
  tip: string | null;
  /** The part or figure outlined on the page, or null. */
  lit: string | null;
  /** The page explained, or null for a page without an entry. */
  page: AssistantPage | null;
  /** The limits of the rules that watch the page's thing, once the panel has read them. */
  limits: Limits;
}

/** Where the panel being open is remembered, in this browser, as the view choice is. */
const storageKey = "veyra.assistant";

const listeners = new Set<() => void>();

let state: AssistantState = { open: readOpen(), marks: false, tip: null, lit: null, page: null, limits: emptyLimits };

function readOpen(): boolean {
  try {
    return localStorage.getItem(storageKey) === "open";
  } catch {
    return false;
  }
}

function writeOpen(open: boolean): void {
  try {
    if (open) {
      localStorage.setItem(storageKey, "open");
    } else {
      localStorage.removeItem(storageKey);
    }
  } catch {
    // A browser that keeps nothing opens the Assistant closed next time.
  }
}

function set(patch: Partial<AssistantState>): void {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

/**
 * The Assistant's state, and the changes a person makes to it.
 *
 * @returns The state and its actions.
 */
export function useAssistant() {
  const current = useSyncExternalStore(subscribe, () => state);

  return { ...current, ...assistantActions };
}

/** The changes a person makes to the Assistant. */
export const assistantActions = {
  /**
   * Opens or closes the panel. Closing it takes the marks off the page.
   *
   * @param open - Whether it is open.
   */
  setOpen(open: boolean): void {
    writeOpen(open);
    set(open ? { open } : { open, marks: false, tip: null, lit: null });
  },

  /**
   * Shows or hides the marks; showing them opens the first part's note.
   *
   * @param marks - Whether they show.
   */
  setMarks(marks: boolean): void {
    set({ marks, tip: null, lit: null });
  },

  /**
   * Opens a part's note, or closes it.
   *
   * @param tip - The part, or null.
   */
  setTip(tip: string | null): void {
    set({ tip, lit: tip });
  },

  /**
   * Outlines a part or figure on the page, or nothing.
   *
   * @param lit - Its ID, or null.
   */
  setLit(lit: string | null): void {
    set({ lit });
  },

  /**
   * Keeps the limits read for the page's thing, so the notes on the page read as the panel does.
   *
   * @param limits - The limits.
   */
  setLimits(limits: Limits): void {
    set({ limits });
  },
};

/**
 * Tells the Assistant which page is open and what its screen holds (ADR 0070). A screen with an entry calls it once;
 * leaving the screen tells the Assistant no page is explained.
 *
 * @param entry - The page's entry; null where the page has none, such as an area its entry does not explain yet.
 * @param data - The data the screen holds; null while it is read.
 * @param thing - The thing's ID, or null for a page about no thing.
 */
export function useAssistantPage<D>(entry: AssistantEntry<D> | null, data: D | null, thing: string | null): void {
  // The page comes and goes with its entry and thing only: a refresh of the screen's data keeps the limits read for
  // the thing, the numbers on the page, and the open note.
  useEffect(() => {
    if (!entry) {
      return;
    }

    const explained = entry as AssistantEntry<unknown>;

    set({ page: { entry: explained, data: null, thing } });

    return () => {
      if (state.page?.entry === explained && state.page.thing === thing) {
        set({ page: null, marks: false, tip: null, lit: null, limits: emptyLimits });
      }
    };
  }, [entry, thing]);

  // Runs after the effect above, so the page it set gets the data at once.
  useEffect(() => {
    const page = state.page;

    if (entry && page?.entry === entry && page.thing === thing && page.data !== data) {
      set({ page: { ...page, data } });
    }
  }, [entry, data, thing]);
}

/** Resets the state, for tests. */
export function resetAssistantForTests(): void {
  state = { open: false, marks: false, tip: null, lit: null, page: null, limits: emptyLimits };
  listeners.forEach((listener) => listener());
}
