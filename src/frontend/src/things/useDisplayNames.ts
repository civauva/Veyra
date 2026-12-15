import { useCallback, useContext, useEffect, useSyncExternalStore } from "react";

import { api } from "../api/client";
import type { DisplayName, DisplayNameKind } from "../api/types";
import { SessionContext } from "../session/SessionContext";

/** The display names as last read, for whom, and why the read failed (ADR 0072). */
interface DisplayNamesState {
  /** The person they were read for; null before the first read. */
  owner: string | null;
  /** The names by `kind:name`; empty while they are read. */
  names: ReadonlyMap<string, string>;
  /** Why the read failed, or null. */
  error: string | null;
}

/*
 * One list for the whole app, read once per person: a page's header, its lists, the map and the sidebar all show the
 * same names without reading them again. A change is made here first, so all of them agree at once, and taken back if
 * the server refuses it.
 */
let state: DisplayNamesState = { owner: null, names: new Map(), error: null };
const listeners = new Set<() => void>();

/** Replaces the list and tells every reader. */
function publish(next: DisplayNamesState): void {
  state = next;

  for (const listener of listeners) {
    listener();
  }
}

/** Adds a reader; answers how to take it away again. */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

/** The list as it is now. */
function snapshot(): DisplayNamesState {
  return state;
}

/**
 * A thing's key in the list. Names are matched without regard to case, as the map matches blocks: one server is
 * `SQL-PROD-01` in one store and `sql-prod-01` in another.
 */
function keyOf(kind: DisplayNameKind, name: string): string {
  return `${kind}:${name.toLowerCase()}`;
}

/** Reads a person's display names, unless they are read or being read already. */
function load(owner: string): void {
  if (state.owner === owner) {
    return;
  }

  state = { owner, names: new Map(), error: null };

  // Called through a promise, so a missing or throwing client fails the read rather than the page.
  Promise.resolve()
    .then(() => api.displayNames())
    .then(
      (list) => {
        if (state.owner === owner) {
          publish({
            owner,
            names: new Map((list?.items ?? []).map((one: DisplayName) => [keyOf(one.kind, one.name), one.displayName])),
            error: null,
          });
        }
      },
      (failure: unknown) => {
        if (state.owner === owner) {
          publish({ ...state, error: failure instanceof Error ? failure.message : String(failure) });
        }
      },
    );
}

/** Forgets the list, so the next reader reads it again. For tests, which each start with a fresh server. */
export function forgetDisplayNames(): void {
  state = { owner: null, names: new Map(), error: null };
}

/**
 * Puts a list in place without reading it, as if the server had answered: for tests of the words that name things.
 *
 * @param list - The display names.
 */
export function seedDisplayNames(list: readonly DisplayName[]): void {
  publish({
    owner: null,
    names: new Map(list.map((one) => [keyOf(one.kind, one.name), one.displayName])),
    error: null,
  });
}

/**
 * A thing's display name as last read, for the words that name things outside a component: alert titles, what an
 * alert means, a server's or a container's name (VEY-256). The app re-renders when the list arrives or changes, so
 * these words follow it.
 *
 * @param kind - The thing's kind.
 * @param name - Its name in telemetry; a container's is its host and its name, `web-01/shop-api`.
 * @returns The display name, or null when it has none.
 */
export function displayNameOf(kind: DisplayNameKind, name: string): string | null {
  return state.names.get(keyOf(kind, name)) ?? null;
}

/**
 * Whether a thing's kind takes a display name: an uptime check has a name of its own, and a job none to label.
 *
 * @param kind - The kind, as a thing id names it.
 * @returns True for a service, host, database server, or container.
 */
export function takesDisplayName(kind: string): kind is DisplayNameKind {
  return kind === "service" || kind === "host" || kind === "database" || kind === "container";
}

/** What {@link useDisplayNames} answers. */
export interface DisplayNamesView {
  /**
   * A thing's display name.
   *
   * @param kind - The thing's kind.
   * @param name - Its name in telemetry, as its id holds it.
   * @returns The display name, or null when it has none.
   */
  nameOf(kind: DisplayNameKind, name: string): string | null;
  /**
   * Gives a thing a display name, or takes it away with null or blank: every reader shows it at once, and the change
   * is taken back if the server refuses it. Admins only; the server refuses anyone else.
   *
   * @param kind - The thing's kind.
   * @param name - Its name in telemetry.
   * @param displayName - The new display name, or null to take it away.
   * @throws The server's refusal, after the list went back.
   */
  setName(kind: DisplayNameKind, name: string, displayName: string | null): Promise<void>;
  /** Why the names could not be read, or null. */
  error: string | null;
}

/**
 * The display names of the things the signed-in person may see (ADR 0072): labels people give things, never a rename,
 * read once and shared by every header, list and drawing.
 *
 * @returns The names, and how to change one.
 */
export function useDisplayNames(): DisplayNamesView {
  // Outside a session, as in a screen's own test, there are no names to read.
  const session = useContext(SessionContext);
  const owner = session?.state.status === "signedIn" ? session.state.session.id : null;
  const current = useSyncExternalStore(subscribe, snapshot);

  useEffect(() => {
    if (owner !== null) {
      load(owner);
    }
  }, [owner]);

  const names = current.owner === owner ? current.names : null;

  const nameOf = useCallback((kind: DisplayNameKind, name: string) => names?.get(keyOf(kind, name)) ?? null, [names]);

  const setName = useCallback(async (kind: DisplayNameKind, name: string, displayName: string | null) => {
    const trimmed = displayName?.trim() ?? "";
    const before = state;
    const next = new Map(before.names);

    if (trimmed) {
      next.set(keyOf(kind, name), trimmed);
    } else {
      next.delete(keyOf(kind, name));
    }

    publish({ ...before, names: next });

    try {
      await api.setDisplayName(kind, name, trimmed || null);
    } catch (failure) {
      if (state.owner === before.owner) {
        const back = new Map(state.names);
        const was = before.names.get(keyOf(kind, name));

        if (was === undefined) {
          back.delete(keyOf(kind, name));
        } else {
          back.set(keyOf(kind, name), was);
        }

        publish({ ...state, names: back });
      }

      throw failure;
    }
  }, []);

  return { nameOf, setName, error: current.owner === owner ? current.error : null };
}
