import { useEffect, useSyncExternalStore } from "react";

import { useEmbedded } from "../ui/embedded";
import { emptyLimits, type AssistantEntry, type Limits } from "./entry";

/*
 * The Assistant's state, shared by the top bar's icon, the panel, and the outline on the page (ADR 0070). It lives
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
  /** The part the walk-through stands at, or null when it is not walking. */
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

let state: AssistantState = { open: readOpen(), tip: null, lit: null, page: null, limits: emptyLimits };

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
   * Opens or closes the panel. Closing it ends the walk and the outline on the page.
   *
   * @param open - Whether it is open.
   */
  setOpen(open: boolean): void {
    writeOpen(open);
    set(open ? { open } : { open, tip: null, lit: null });
  },

  /**
   * Walks to a part, outlining it on the page, or ends the walk.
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
export function useAssistantPage<D>(own: AssistantEntry<D> | null, data: D | null, thing: string | null): void {
  // A page drawn inside another, as a service inside an incident, is a part of that page: the outer page stays the
  // one explained.
  const entry = useEmbedded() === null ? own : null;

  // The page comes and goes with its entry and thing only: a refresh of the screen's data keeps the limits read for
  // the thing and the walk.
  useEffect(() => {
    if (!entry) {
      return;
    }

    const explained = entry as AssistantEntry<unknown>;

    set({ page: { entry: explained, data: null, thing } });

    return () => {
      if (state.page?.entry === explained && state.page.thing === thing) {
        set({ page: null, tip: null, lit: null, limits: emptyLimits });
      }
    };
  }, [entry, thing]);

  // Runs after the effect above, so the page it set gets the data at once.
  useEffect(() => {
    const page = state.page;

    if (entry && page?.entry === entry && page.thing === thing && !sameData(page.data, data)) {
      set({ page: { ...page, data } });
    }
  }, [entry, data, thing]);
}

/**
 * Whether a screen's data is what the page holds already. A screen may build its data anew on every draw, and the
 * Assistant draws the shell, and so the screen, again on every change: taking an equal object as new data would set it
 * again without end (VEY-260). Plain objects and arrays are compared by their contents; anything else by identity.
 */
function sameData(held: unknown, data: unknown): boolean {
  if (Object.is(held, data)) {
    return true;
  }

  if (Array.isArray(held) && Array.isArray(data)) {
    return held.length === data.length && held.every((value, index) => sameData(value, data[index]));
  }

  if (!isPlain(held) || !isPlain(data)) {
    return false;
  }

  const keys = Object.keys(held);

  return (
    keys.length === Object.keys(data).length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(data, key) && sameData(held[key], data[key]))
  );
}

/** Whether a value is a plain object, as a screen's reading is, rather than a class instance or a date. */
function isPlain(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") {
    return false;
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}

/** Resets the state, for tests. */
export function resetAssistantForTests(): void {
  state = { open: false, tip: null, lit: null, page: null, limits: emptyLimits };
  listeners.forEach((listener) => listener());
}
