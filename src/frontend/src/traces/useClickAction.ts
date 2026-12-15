import { useCallback, useEffect, useState } from "react";

import { api, ApiError } from "../api/client";
import type { ClickAction } from "../api/types";

/** What {@link useClickAction} answers. */
export interface ClickActionState {
  /** The action's figures: undefined while they are read, null when it has no other traced click. */
  action: ClickAction | null | undefined;
  /** Catches the next 20 clicks of the action for every visitor, for an hour; answers what to tell the person. */
  catchMore: () => Promise<string>;
}

/**
 * One browser app action's clicks over the day up to a moment (ADR 0086): how they split at p50 and p95, and a way to
 * catch the next ones like it.
 *
 * @param service - The browser app's service.
 * @param environment - Its environment, or null when the trace has none.
 * @param action - The action, such as `Save order`.
 * @param at - The moment, in milliseconds since the epoch: the click's start.
 */
export function useClickAction(
  service: string,
  environment: string | null,
  action: string,
  at: number,
): ClickActionState {
  const [found, setFound] = useState<ClickAction | null | undefined>(undefined);

  useEffect(() => {
    const abort = new AbortController();
    const window = { from: new Date(at - 24 * 3_600_000).toISOString(), to: new Date(at + 3_600_000).toISOString() };

    api
      .clickActions(service, environment, window, abort.signal)
      .then((answer) => setFound(answer.actions.find((one) => one.action === action) ?? null))
      .catch(() => {
        if (!abort.signal.aborted) {
          setFound(null);
        }
      });

    return () => abort.abort();
  }, [service, environment, action, at]);

  const catchMore = useCallback(async () => {
    if (!environment) {
      return "The trace names no environment, so no rule can be made for it.";
    }

    try {
      await api.createCatchRule({
        service,
        environment,
        action,
        route: null,
        onlyMine: false,
        slowerThanMs: null,
        failedOnly: false,
        maxTraces: 20,
        minutes: 60,
      });

      return "Catching the next 20 clicks of this action, for an hour. Browsers learn it within a minute.";
    } catch (error) {
      return error instanceof ApiError ? error.message : "Could not make the rule.";
    }
  }, [service, environment, action]);

  return { action: found, catchMore };
}
