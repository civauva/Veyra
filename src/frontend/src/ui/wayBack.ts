import { useEffect, useSyncExternalStore } from "react";
import { useLocation, useNavigationType } from "react-router";

/** A page the person was on: where it is, as it was, and what its trail called it. */
export interface WayEntry {
  /** Its path with its query and anchor, as the person left it. */
  path: string;
  /** Its name for the way back, such as `Overview` or `payments-gateway: Routes`; null until it was named. */
  label: string | null;
}

/** The browser's history as Veyra saw it: each entry's key in order, where the person is, and each entry. */
export interface WayState {
  /** The history entries' keys, oldest first. */
  order: string[];
  /** Where in them the person is. */
  index: number;
  /** Each entry by its key. */
  entries: Record<string, WayEntry>;
}

/** An empty history, before the first page. */
export const noWay: WayState = { order: [], index: -1, entries: {} };

/**
 * Follows the browser's history one step (ADR 0058): a new page drops what lay ahead of it, a replaced page takes its
 * entry's place, and Back or Forward to an entry already seen moves to it.
 *
 * @param state - The history so far.
 * @param key - The entry the browser is on now, as the router keys it.
 * @param path - Its path, with its query and anchor.
 * @param kind - How the browser got there: `PUSH`, `REPLACE`, or `POP`.
 * @returns The history after the step.
 */
export function stepWay(state: WayState, key: string, path: string, kind: "PUSH" | "REPLACE" | "POP"): WayState {
  const known = state.order.indexOf(key);
  const entry: WayEntry = { path, label: state.entries[key]?.label ?? null };

  if (known >= 0) {
    return { ...state, index: known, entries: { ...state.entries, [key]: entry } };
  }

  if (kind === "REPLACE" && state.index >= 0) {
    const order = [...state.order];
    const replaced = order[state.index];
    const entries = Object.fromEntries(Object.entries(state.entries).filter(([each]) => each !== replaced));

    order[state.index] = key;

    return { order, index: state.index, entries: { ...entries, [key]: entry } };
  }

  const order = [...state.order.slice(0, state.index + 1), key];
  const entries: Record<string, WayEntry> = { [key]: entry };

  // Entries dropped from ahead are forgotten, so the history kept for the tab does not grow without end.
  for (const kept of order) {
    const known = state.entries[kept];

    if (known && kept !== key) {
      entries[kept] = known;
    }
  }

  return { order, index: order.length - 1, entries };
}

/**
 * Names the entry the person is on.
 *
 * @param state - The history.
 * @param key - The entry.
 * @param label - Its name.
 * @param fallback - Whether the name is only the menu's, which a name from the screen's own trail takes precedence over.
 * @returns The history with the name.
 */
export function nameWay(state: WayState, key: string, label: string, fallback = false): WayState {
  const entry = state.entries[key];

  if (!entry || entry.label === label || (fallback && entry.label !== null)) {
    return state;
  }

  return { ...state, entries: { ...state.entries, [key]: { ...entry, label } } };
}

/** Where the person came from, and how many steps of history back it is. */
export interface WayBack extends WayEntry {
  /** The steps back through the browser's history: one, or more past the page's own areas and views. */
  steps: number;
}

/**
 * Where the person came from (ADR 0058): the latest history entry before the page that is not the page itself, in
 * another view or another of its areas. None when that entry is on the page's own trail, which leads there already,
 * and none for a page opened from outside Veyra.
 *
 * @param state - The history.
 * @param pathname - The page's path, without its query.
 * @param trail - The paths the trail's steps lead to, from the top.
 * @returns The entry, named, with the steps back to it; or null.
 */
export function cameFrom(state: WayState, pathname: string, trail: string[]): WayBack | null {
  const steps = trail.map(bare);
  // Below the kind's list, a step is the thing itself: its other areas and items are the same thing.
  const things = steps.slice(1);
  const same = (path: string) =>
    path === pathname ||
    path.startsWith(`${pathname}/`) ||
    things.some((thing) => path === thing || path.startsWith(`${thing}/`));

  for (let index = state.index - 1; index >= 0; index -= 1) {
    const key = state.order[index];
    const entry = key === undefined ? undefined : state.entries[key];

    if (!entry) {
      return null;
    }

    const before = bare(entry.path);

    if (same(before)) {
      continue;
    }

    return entry.label && !steps.includes(before) ? { ...entry, steps: state.index - index } : null;
  }

  return null;
}

/**
 * A screen's name for the way back, from its trail: the last step, after the thing it belongs to when the trail is
 * deeper than a list, such as `payments-gateway: Routes`.
 *
 * @param labels - The trail's steps that are words, from the top; a step that is a control counts as null.
 * @returns The name, or null when the trail's end is not words.
 */
export function wayLabel(labels: (string | null)[]): string | null {
  const last = labels[labels.length - 1];
  const owner = labels.length >= 3 ? labels[labels.length - 2] : null;

  if (!last) {
    return null;
  }

  return owner ? `${owner}: ${last}` : last;
}

// A path without its query and anchor.
function bare(path: string): string {
  return path.split(/[?#]/)[0] ?? path;
}

// The history lives for the tab, as the browser keeps its own, so a reload keeps the way back.
const storageKey = "veyra.way";
const listeners = new Set<() => void>();
let current: WayState = read();

function read(): WayState {
  try {
    const kept = sessionStorage.getItem(storageKey);

    return kept ? (JSON.parse(kept) as WayState) : noWay;
  } catch {
    return noWay;
  }
}

function write(next: WayState): void {
  if (next === current) {
    return;
  }

  current = next;

  try {
    sessionStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // A browser that keeps nothing still has the way back until a reload.
  }

  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

function snapshot(): WayState {
  return current;
}

function serverSnapshot(): WayState {
  return noWay;
}

/**
 * Follows the browser's history as the person moves through Veyra. The app calls it once, beside every screen, so it
 * steps before any screen names its entry.
 */
export function useFollowWay(): void {
  const location = useLocation();
  const kind = useNavigationType();
  const path = `${location.pathname}${location.search}${location.hash}`;

  useEffect(() => {
    write(stepWay(current, location.key, path, kind));
  }, [location.key, path, kind]);
}

/**
 * Names the page the person is on, for the next page's way back. The history has stepped by then: the app follows it
 * beside the screens, whose effects run after.
 *
 * @param label - Its name; null when it has none to give.
 * @param fallback - Whether it is only the menu's name, which the screen's own trail takes precedence over.
 */
export function useNameWay(label: string | null, fallback = false): void {
  const location = useLocation();

  useEffect(() => {
    if (label) {
      write(nameWay(current, location.key, label, fallback));
    }
  }, [label, fallback, location.key]);
}

/**
 * The navigation state a main-menu link passes: a page opened from the menu is a fresh start, not a drill-in, so it
 * has no way back (ADR 0058). The router keeps it with the history entry, so Back and Forward to it agree.
 */
export const fromMenu = { way: "menu" } as const;

/**
 * Whether a history entry was opened from the main menu.
 *
 * @param state - The entry's navigation state, as the router gives it.
 * @returns True when a menu link opened it.
 */
export function openedFromMenu(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as { way?: unknown }).way === fromMenu.way;
}

/**
 * Where the person came from, for the start of a screen's trail (ADR 0058), and names the screen for the next one.
 *
 * @param label - The screen's own name, as the next screen's way back will say it; null when its trail has none.
 * @param trail - The paths the trail's steps lead to.
 * @returns The previous page, or null when there is none, the trail itself leads there, or the menu opened the page.
 */
export function useCameFrom(label: string | null, trail: string[]): WayBack | null {
  const location = useLocation();
  const state = useSyncExternalStore(subscribe, snapshot, serverSnapshot);

  useNameWay(label);

  if (openedFromMenu(location.state) || state.order[state.index] !== location.key) {
    return null;
  }

  return cameFrom(state, location.pathname, trail);
}

/**
 * Forgets the history, as a new tab starts; for tests that start afresh.
 */
export function forgetWay(): void {
  write(noWay);
}
