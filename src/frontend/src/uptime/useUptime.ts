import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";

import { api } from "../api/client";
import type {
  CheckOutage,
  CheckResult,
  CheckState,
  CheckWatches,
  UptimeCheckDetail,
  UptimeCheckList,
} from "../api/types";
import { useShell } from "../app/shellContext";
import { useMetricData } from "../metrics/useMetricData";

/** The window outside a shell, as in a component test: the last 24 hours. */
function outsideWindow(): { from: string; to: string } {
  return { from: new Date(Date.now() - 86_400_000).toISOString(), to: new Date().toISOString() };
}

/** The states the list can be narrowed to, with their button words; null is every check. */
export const stateChoices: readonly [CheckState | null, string][] = [
  [null, "All"],
  ["down", "Down"],
  ["up", "Up"],
  ["waiting", "Waiting"],
  ["paused", "Paused"],
];

/** The list's choices, kept in the address so a link shares them. */
export interface UptimeChoices {
  /** Words the name or target must hold, as typed; the request waits until typing pauses. */
  text: string;
  /** The words the request asks with. */
  q: string;
  /** Only checks in this state; null for every one. */
  state: CheckState | null;
  /** Changes the words. */
  setText(text: string): void;
  /** Changes the state. */
  setState(state: CheckState | null): void;
}

/**
 * The list's search and state, kept in the address as `q` and `state`. The search asks the server once typing pauses
 * for 300 ms; the browser never filters rows itself.
 *
 * @returns The choices and their setters.
 */
export function useUptimeChoices(): UptimeChoices {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const raw = params.get("state");
  const state = stateChoices.some(([value]) => value === raw) ? (raw as CheckState) : null;
  const [text, setText] = useState(q);

  useEffect(() => {
    if (text === q) {
      return;
    }

    const timer = window.setTimeout(() => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);

          if (text.trim()) {
            next.set("q", text.trim());
          } else {
            next.delete("q");
          }

          return next;
        },
        { replace: true },
      );
    }, 300);

    return () => window.clearTimeout(timer);
  }, [text, q, setParams]);

  const chooseState = useCallback(
    (next: CheckState | null) =>
      setParams(
        (current) => {
          const copy = new URLSearchParams(current);

          if (next) {
            copy.set("state", next);
          } else {
            copy.delete("state");
          }

          return copy;
        },
        { replace: true },
      ),
    [setParams],
  );

  return { text, q, state, setText, setState: chooseState };
}

/** What {@link useUptimeChecks} gives a screen. */
export interface UptimeChecksView {
  /** The latest answer, kept on screen while new choices are asked for; null before the first. */
  list: UptimeCheckList | null;
  /** Why the latest read failed, or null. */
  error: string | null;
  /** Asks again at once, as after a check was added. */
  reload(): void;
}

/**
 * The uptime checks of the shell's environment, with their uptime over its time range (ADR 0049), read again on the
 * shell's refresh. The search and the state are request parameters.
 *
 * @param choices - The search and the state.
 * @returns The list with its counts, the latest error, and a way to ask again.
 */
export function useUptimeChecks(choices: Pick<UptimeChoices, "q" | "state">): UptimeChecksView {
  const { status, time } = useShell();
  const environment = status.environment;
  const [round, setRound] = useState(0);
  const key = `uptime-${JSON.stringify({ choice: time?.choice ?? null, environment, round })}`;
  const { data, error } = useMetricData(
    key,
    (signal) =>
      api.uptimeChecks(
        { ...(time ? time.window() : outsideWindow()), environment, state: choices.state, q: choices.q },
        signal,
      ),
    { choices: JSON.stringify({ q: choices.q, state: choices.state }) },
  );

  return { list: data, error, reload: useCallback(() => setRound((value) => value + 1), []) };
}

/**
 * The uptime checks that watch one service or host (VEY-150), with their uptime over the shell's time range, for that
 * service's or host's page. The server picks them; the browser never filters the list.
 *
 * @param watches - The service or host.
 * @param environment - The page's environment; null for every one the person sees.
 * @returns The checks, or null before the first answer, and the latest error.
 */
export function useWatchingChecks(
  watches: CheckWatches,
  environment: string | null,
): { list: UptimeCheckList | null; error: string | null } {
  const { time } = useShell();
  const key = `uptime-watching-${JSON.stringify({ watches, environment, choice: time?.choice ?? null })}`;
  const { data, error } = useMetricData(key, (signal) =>
    api.uptimeChecks({ ...(time ? time.window() : outsideWindow()), environment, state: null, q: "", watches }, signal),
  );

  return { list: data, error };
}

/** What {@link useUptimeCheck} gives a screen. */
export interface UptimeCheckView {
  /** The check over the window; null before it arrives. */
  details: UptimeCheckDetail | null;
  /** Whether the server knows no such check, or the person's teams do not see it. */
  notFound: boolean;
  /** Why the latest read failed, or null. */
  error: string | null;
  /** Asks again at once, as after the check was changed. */
  reload(): void;
}

/**
 * One check over the shell's time range: its uptime and its response time, read again on the shell's refresh.
 *
 * @param id - The check's ID.
 * @returns The check, whether it is unknown, the latest error, and a way to ask again.
 */
export function useUptimeCheck(id: string): UptimeCheckView {
  const { time } = useShell();
  const [round, setRound] = useState(0);
  const key = `uptime-check-${id}-${JSON.stringify(time?.choice ?? null)}-${round}`;
  const { data, notFound, error } = useMetricData(key, (signal) =>
    api.uptimeCheck(id, time ? time.window() : outsideWindow(), signal),
  );

  return { details: data, notFound, error, reload: useCallback(() => setRound((value) => value + 1), []) };
}

/**
 * A check's outages over the shell's time range: a part of the Advanced view, so the Simple view never asks.
 *
 * @param id - The check's ID.
 * @param advanced - Whether the Advanced view is on.
 * @returns The outages, newest first; null before they arrive or in the Simple view.
 */
export function useCheckOutages(id: string, advanced: boolean): CheckOutage[] | null {
  const { time } = useShell();
  const key = `uptime-outages-${id}-${JSON.stringify(time?.choice ?? null)}-${advanced}`;
  const { data } = useMetricData(key, (signal) =>
    advanced ? api.uptimeOutages(id, time ? time.window() : outsideWindow(), signal) : Promise.resolve(null),
  );

  return data;
}

/** What {@link useCheckResults} gives a screen. */
export interface CheckResultsView {
  /** The results read so far, newest first; null before the first page or in the Simple view. */
  results: CheckResult[] | null;
  /** Whether older results remain. */
  more: boolean;
  /** Reads the next page of older results. */
  loadMore(): void;
}

/**
 * A check's runs, newest first, a page at a time: a part of the Advanced view, so the Simple view never asks. A moment
 * of the response chart or an outage opens them from a time of its own (ADR 0058), as `before` in the address.
 *
 * @param id - The check's ID.
 * @param advanced - Whether the Advanced view is on.
 * @param before - Only runs before this instant; null for the newest.
 * @returns The results read so far, whether more remain, and a way to read them.
 */
export function useCheckResults(id: string, advanced: boolean, before: string | null = null): CheckResultsView {
  const key = `uptime-results-${id}-${advanced}-${before ?? "newest"}`;
  // Older pages belong to the key they were read for, so another check or view starts again from its first page.
  const [pages, setPages] = useState<{ key: string; results: CheckResult[]; next: string | null }>({
    key,
    results: [],
    next: null,
  });
  const { data } = useMetricData(key, (signal) =>
    advanced ? api.uptimeResults(id, before, signal) : Promise.resolve(null),
  );
  const older = pages.key === key ? pages.results : [];
  const cursor = older.length > 0 ? pages.next : (data?.next ?? null);

  const loadMore = useCallback(() => {
    if (!cursor) {
      return;
    }

    void api.uptimeResults(id, cursor).then((page) => {
      setPages((current) => ({
        key,
        results: [...(current.key === key ? current.results : []), ...page.results],
        next: page.next,
      }));
    });
  }, [cursor, id, key]);

  return {
    results: data ? [...data.results, ...older] : null,
    more: cursor !== null,
    loadMore,
  };
}
