import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { MetricRange } from "../api/types";
import { rangeWindow } from "../metrics/metricRange";
import type { NPlusOneFindings } from "../api/types";

/** What {@link useNPlusOneFindings} gives a screen. */
export interface NPlusOneFindingsState {
  /** The findings, or null while they are read. */
  data: NPlusOneFindings | null;
  /** What went wrong, or null. */
  error: string | null;
}

/** The answer of one request, remembered with the request it answers. */
interface Answer {
  key: string;
  state: NPlusOneFindingsState;
}

/**
 * A service's stored N+1 findings (VEY-99, ADR 0039): each route and statement the reads every five minutes found one
 * request running ten times or more in the window, since when, and whether it is gone
 * (`GET /api/v1/findings/n-plus-one`).
 *
 * @param service - The service.
 * @param environment - Its environment, or null for all of them.
 * @param window - The window the service's screen answered, as `from~to`; or its range, read as it stands when asked,
 *   for a service that sends no request metrics; or null to read nothing yet.
 * @returns The findings, or what went wrong.
 */
export function useNPlusOneFindings(
  service: string,
  environment: string | null,
  window: MetricRange | null,
): NPlusOneFindingsState {
  const key = window ? `${service}#${environment ?? ""}#${window}` : "";
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    if (!window) {
      return undefined;
    }

    const controller = new AbortController();
    const asked = `${service}#${environment ?? ""}#${window}`;

    api.nPlusOneFindings(service, environment, rangeWindow(window, Date.now()), controller.signal).then(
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
