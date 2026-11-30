import { useEffect, useState } from "react";

import { useAlertsChanged } from "../alerts/alertsChanged";
import { api, ApiError } from "../api/client";
import type { HomeSnapshot } from "../api/types";

/** How often the snapshot is fetched again (home dashboards design: polled every 15 seconds). */
export const refreshMilliseconds = 15_000;

/** What {@link useHomeSnapshot} returns. */
export interface HomeSnapshotState {
  /** The latest snapshot, kept when a later refresh fails; null before the first one arrives. */
  snapshot: HomeSnapshot | null;
  /** Why the latest request failed, or null when it worked. */
  error: string | null;
}

/**
 * Fetches the home snapshot and keeps it fresh every 15 seconds. A failed refresh keeps the last picture on screen
 * and reports the error beside it, so a short outage does not blank the home. When someone ignores an alert, it asks
 * at once, so the alert leaves the bell and Needs attention without waiting (ADR 0031).
 *
 * @param environment - The environment to show, or null for all of them.
 * @param enabled - Whether to ask at all: a person whose teams do not open the Overview would be refused (ADR 0047),
 *   so nothing is asked and the state stays empty. True when left out.
 * @returns The latest snapshot and the latest error.
 */
export function useHomeSnapshot(environment: string | null, enabled = true): HomeSnapshotState {
  const [state, setState] = useState<HomeSnapshotState>({ snapshot: null, error: null });
  const [asked, setAsked] = useState(0);

  useAlertsChanged(() => setAsked((times) => times + 1));

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    let controller: AbortController | null = null;
    let stopped = false;

    async function load() {
      controller?.abort();
      controller = new AbortController();

      try {
        const snapshot = await api.home(environment, controller.signal);

        if (!stopped) {
          setState({ snapshot, error: null });
        }
      } catch (error) {
        if (stopped || (error instanceof DOMException && error.name === "AbortError")) {
          return;
        }

        const message = error instanceof ApiError ? error.message : "Veyra could not be reached.";
        setState((previous) => ({ snapshot: previous.snapshot, error: message }));
      }
    }

    void load();
    const timer = window.setInterval(() => void load(), refreshMilliseconds);

    return () => {
      stopped = true;
      window.clearInterval(timer);
      controller?.abort();
    };
  }, [environment, asked, enabled]);

  return state;
}
