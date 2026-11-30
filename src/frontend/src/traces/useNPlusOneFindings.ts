import { useEffect, useState } from "react";

import { api } from "../api/client";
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
 * @param window - The window, as the service's screen answered it.
 * @returns The findings, or what went wrong.
 */
export function useNPlusOneFindings(
  service: string,
  environment: string | null,
  window: { from: string; to: string } | null,
): NPlusOneFindingsState {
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

    api.nPlusOneFindings(service, environment, { from, to }, controller.signal).then(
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
