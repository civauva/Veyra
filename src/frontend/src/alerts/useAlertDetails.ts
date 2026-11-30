import { useEffect, useRef, useState } from "react";

import { api, ApiError } from "../api/client";
import type { AlertDetails } from "../api/types";
import { useShell } from "../app/shellContext";
import { useAlertsChanged } from "./alertsChanged";

/** How often an open alert is fetched again outside a shell: as often as the home, so both tell the same story. */
export const refreshMilliseconds = 15_000;

/** What {@link useAlertDetails} returns. */
export interface AlertDetailsState {
  /** The latest details, kept when a later refresh fails; null before they arrive. */
  alert: AlertDetails | null;
  /** True when there is no such alert, or it is older than 30 days. */
  notFound: boolean;
  /** Why the latest request failed, or null when it worked. */
  error: string | null;
}

/**
 * Fetches one alert with its chart over the shell's time range, and asks again on the shell's refresh; Live moves the
 * window with now (ADR 0022). A resolved alert in a window of one's own no longer changes, so it is read once. Outside
 * a shell, as in a test, the chart runs around the alert and an open alert is read again every 15 seconds. When
 * someone ignores an alert, it asks at once, so an ignored one shows it ended (ADR 0031).
 *
 * @param id - The alert ID from the URL.
 * @returns The details, whether the alert exists, and the latest error.
 */
export function useAlertDetails(id: string): AlertDetailsState {
  const { time } = useShell();
  const choice = time ? JSON.stringify(time.choice) : null;
  // The latest shell time, read when asking: its window is worked out against now on every read, so Live moves.
  const latest = useRef(time);

  useEffect(() => {
    latest.current = time;
  });

  const every = time ? time.refreshMs : refreshMilliseconds;
  const [state, setState] = useState<AlertDetailsState & { id: string }>({
    id,
    alert: null,
    notFound: false,
    error: null,
  });

  // Another alert in the URL starts from nothing, not from the previous alert's picture. Another range keeps the
  // alert on screen until its new chart arrives.
  if (state.id !== id) {
    setState({ id, alert: null, notFound: false, error: null });
  }

  const resolved = state.id === id && state.alert?.resolvedAt != null;
  // A window that ends now moves, so even a resolved alert's chart is read again; a fixed one does not.
  const moving = time !== undefined && time.choice.preset !== null;
  const still = resolved && !moving;
  const [asked, setAsked] = useState(0);

  useAlertsChanged(() => setAsked((times) => times + 1));

  useEffect(() => {
    let controller: AbortController | null = null;
    let stopped = false;

    async function load() {
      controller?.abort();
      controller = new AbortController();

      try {
        const span = latest.current ? latest.current.window() : null;
        const alert = await api.alert(id, span, controller.signal);

        if (!stopped) {
          setState({ id, alert, notFound: false, error: null });
        }
      } catch (error) {
        if (stopped || (error instanceof DOMException && error.name === "AbortError")) {
          return;
        }

        if (error instanceof ApiError && error.status === 404) {
          setState({ id, alert: null, notFound: true, error: null });

          return;
        }

        const message = error instanceof ApiError ? error.message : "Veyra could not be reached.";
        setState((previous) => ({ ...previous, error: message }));
      }
    }

    void load();
    const timer = still || every === null ? null : window.setInterval(() => void load(), every);

    return () => {
      stopped = true;

      if (timer !== null) {
        window.clearInterval(timer);
      }

      controller?.abort();
    };
  }, [id, choice, every, still, asked]);

  return { alert: state.alert, notFound: state.notFound, error: state.error };
}
