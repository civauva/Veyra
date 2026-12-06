import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { MetricRange } from "../api/types";
import { rangeWindow } from "../metrics/metricRange";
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
 * @param window - The window the service's screen answered, as `from~to`; or its range, read as it stands when asked,
 *   for a service that sends no request metrics; or null to read nothing yet.
 * @returns The routes, or what went wrong.
 */
export function useRouteCalls(
  service: string,
  environment: string | null,
  window: MetricRange | null,
): RouteCallsState {
  const key = window ? `${service}#${environment ?? ""}#${window}` : "";
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    if (!window) {
      return undefined;
    }

    const controller = new AbortController();
    const asked = `${service}#${environment ?? ""}#${window}`;

    api.traceRoutes(service, environment, rangeWindow(window, Date.now()), controller.signal).then(
      (data) => setAnswer({ key: asked, state: { data, error: null } }),
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          const error = failure instanceof Error ? failure.message : String(failure);
          setAnswer({ key: asked, state: { data: null, error } });
        }
      },
    );

    return () => controller.abort();
  }, [service, environment, window]);

  return answer && answer.key === key ? answer.state : { data: null, error: null };
}
