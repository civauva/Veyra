import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { RouteCalls } from "../api/types";

/** What {@link useRouteCalls} gives a screen. */
export interface RouteCallsState {
  /** The routes with their calls, or null while they are read. */
  data: RouteCalls | null;
  /** What went wrong, or null. */
  error: string | null;
}

/** The answer of one request, remembered with the request it answers. */
interface Answer {
  key: string;
  state: RouteCallsState;
}

/**
 * What one service's requests called, route by route (VEY-99): the server reads its newest traces in the window
 * (`GET /api/v1/traces/routes`) and answers the database statements and outgoing hosts of each route, with the N+1s.
 *
 * @param service - The service.
 * @param environment - Its environment, or null for all of them.
 * @param window - The window, as the service's screen answered it.
 * @returns The routes, or what went wrong.
 */
export function useRouteCalls(
  service: string,
  environment: string | null,
  window: { from: string; to: string } | null,
): RouteCallsState {
  const key = window ? `${service}#${environment ?? ""}#${window.from}#${window.to}` : "";
  const [answer, setAnswer] = useState<Answer | null>(null);
  const from = window?.from ?? null;
  const to = window?.to ?? null;

  useEffect(() => {
    if (!from || !to) {
      return undefined;
    }

    const controller = new AbortController();
    const asked = `${service}#${environment ?? ""}#${from}#${to}`;

    api.traceRoutes(service, environment, { from, to }, controller.signal).then(
      (data) => setAnswer({ key: asked, state: { data, error: null } }),
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          const error = failure instanceof Error ? failure.message : String(failure);
          setAnswer({ key: asked, state: { data: null, error } });
        }
      },
    );

    return () => controller.abort();
  }, [service, environment, from, to]);

  return answer && answer.key === key ? answer.state : { data: null, error: null };
}
