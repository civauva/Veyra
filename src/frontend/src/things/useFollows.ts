import { useCallback, useEffect, useSyncExternalStore } from "react";

import { api } from "../api/client";
import type { Follow, FollowedThing, FollowKind } from "../api/types";
import { useSession } from "../session/useSession";
import { readThingId, thingLabel } from "./thingId";

/** The follows as last read, for whom, and why the read failed (ADR 0065). */
interface FollowsState {
  /** The person they are of; null before the first read. */
  owner: string | null;
  /** What they follow; null while it is read. */
  follows: FollowedThing[] | null;
  /** Why the read failed, or null. */
  error: string | null;
}

/*
 * One list for the whole app, read once per person: a page draws one Follow button in its header, Account lists the
 * follows, and every one of them shows the same list without reading it again. A change is made here first, so all of
 * them agree at once, and taken back if the server refuses it.
 */
let state: FollowsState = { owner: null, follows: null, error: null };
const listeners = new Set<() => void>();

/** Replaces the list and tells every reader. */
function publish(next: FollowsState): void {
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
function snapshot(): FollowsState {
  return state;
}

/**
 * Reads a person's follows again after a follow, for what the server calls the new one, such as an uptime check's
 * name. Until it answers, the list shows the thing as its id names it; a failed read keeps that. Only the new one's
 * title is taken, so a follow or unfollow made meanwhile is not undone by an answer that predates it.
 */
function readTitle(owner: string, thing: Follow): void {
  const key = followKey(thing);

  Promise.resolve()
    .then(() => api.follows())
    .then(
      (follows) => {
        const title = follows.find((one) => followKey(one) === key)?.title;

        if (title === undefined || state.owner !== owner || state.follows === null) {
          return;
        }

        publish({ ...state, follows: state.follows.map((one) => (followKey(one) === key ? { ...one, title } : one)) });
      },
      () => undefined,
    );
}

/** Reads a person's follows, unless they are read or being read already. */
function load(owner: string): void {
  if (state.owner === owner) {
    return;
  }

  // Readers show nothing followed until the list comes, as they do for anyone else's list, so there is no one to tell.
  state = { owner, follows: null, error: null };

  // Called through a promise, so a missing or throwing client fails the read rather than the page.
  Promise.resolve()
    .then(() => api.follows())
    .then(
      (follows) => {
        if (state.owner === owner) {
          publish({ owner, follows, error: null });
        }
      },
      (failure: unknown) => {
        if (state.owner === owner) {
          publish({ owner, follows: [], error: failure instanceof Error ? failure.message : String(failure) });
        }
      },
    );
}

/**
 * Forgets the list, so the next reader reads it again. For tests, which each start with a fresh server.
 */
export function forgetFollows(): void {
  state = { owner: null, follows: null, error: null };
}

/**
 * A follow's identity, the same for the list and for a thing's id.
 *
 * @param thing - The thing.
 * @returns For example `database::microsoft.sql_server sql-01`.
 */
export function followKey(thing: Follow): string {
  return `${thing.kind}:${thing.environment}:${thing.name}`;
}

/**
 * What a followed thing is called in a list: the server's title, such as an uptime check's name. The server titles
 * anything but a check by the name its page uses, so a database server is then said with its engine, as everywhere.
 *
 * @param thing - The followed thing.
 * @returns For example `Shop home page`, `SQL Server sql-01`, or `payments-gateway`.
 */
export function followTitle(thing: FollowedThing): string {
  return thing.title && thing.title !== thing.name ? thing.title : thingLabel(thing);
}

/** The kinds a person can follow; a job, or the city's lot, cannot be followed (ADR 0065). */
const followable = new Set<string>(["service", "host", "database", "container", "check"]);

/**
 * The thing a pin's id names, as a follow.
 *
 * @param id - The id, `kind:environment:name`.
 * @returns The follow, or null when the thing cannot be followed.
 */
export function followOf(id: string): Follow | null {
  const thing = readThingId(id);

  return thing && followable.has(thing.kind)
    ? { kind: thing.kind as FollowKind, environment: thing.environment, name: thing.name }
    : null;
}

/** What {@link useFollows} answers. */
export interface FollowsView {
  /** What the person follows, each with what people call it; null while it is read. */
  follows: FollowedThing[] | null;
  /** Why the list could not be read, or null. */
  error: string | null;
  /**
   * Whether the person follows a thing.
   *
   * @param thing - The thing.
   */
  isFollowed(thing: Follow): boolean;
  /**
   * Follows a thing or stops following it: every reader shows it at once, and the change is taken back if the server
   * refuses it, as it does a thing the person cannot see.
   *
   * @param thing - The thing.
   * @param on - Whether to follow it.
   * @throws The server's refusal, after the list went back.
   */
  setFollowed(thing: Follow, on: boolean): Promise<void>;
}

/**
 * The things the signed-in person follows (ADR 0065), read once and shared by every Follow button and the Account
 * page.
 *
 * @returns The list, and how to change it.
 */
export function useFollows(): FollowsView {
  const session = useSession();
  const owner = session.state.status === "signedIn" ? session.state.session.id : null;
  const current = useSyncExternalStore(subscribe, snapshot);

  useEffect(() => {
    if (owner !== null) {
      load(owner);
    }
  }, [owner]);

  const mine = current.owner === owner ? current : null;
  const follows = mine?.follows ?? null;

  const isFollowed = useCallback(
    (thing: Follow) => (follows ?? []).some((one) => followKey(one) === followKey(thing)),
    [follows],
  );

  const setFollowed = useCallback(async (followed: Follow, on: boolean) => {
    // Only what names the thing is sent, even when it is given with its title from the list.
    const thing: Follow = { kind: followed.kind, environment: followed.environment, name: followed.name };
    const before = state;
    const others = (before.follows ?? []).filter((one) => followKey(one) !== followKey(thing));

    publish({ ...before, follows: on ? [...others, { ...thing, title: thingLabel(thing) }] : others });

    try {
      await (on ? api.follow(thing) : api.unfollow(thing));

      if (on && before.owner !== null) {
        readTitle(before.owner, thing);
      }
    } catch (failure) {
      if (state.owner === before.owner) {
        publish({ ...state, follows: before.follows });
      }

      throw failure;
    }
  }, []);

  return { follows, error: mine?.error ?? null, isFollowed, setFollowed };
}
