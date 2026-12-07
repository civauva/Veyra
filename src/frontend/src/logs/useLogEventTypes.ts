import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { LogEventTypes } from "../api/types";
import { filtersFromUrl, filtersToApiParams, filtersToUrl, type LogFilters } from "./logFilters";

/** The orders the server lists event types in. */
export type EventTypeOrder = "newest" | "count";

/** What {@link useLogEventTypes} gives the screen. */
export interface LogEventTypesRead {
  /** The types; null while they are read, or when the read failed. */
  types: LogEventTypes | null;
  /** Whether a read is under way. */
  loading: boolean;
  /** Why the read failed, as the server says it; null when it did not. */
  error: string | null;
}

/** One answer, with the request it answers, so an answer to an older request is never shown for a newer one. */
interface Answer {
  key: string;
  types: LogEventTypes | null;
  error: string | null;
}

/**
 * Reads the event types a query's lines fall into (ADR 0060 section 6): the message templates with their counts and
 * trends over the range, in the order asked for. The server counts and sorts; the browser lists what it sends.
 *
 * @param filters - What the person chose: the range and the query.
 * @param environment - Only lines of this environment, the one chosen in the top bar; null for all.
 * @param order - Newest types first, or the types with the most lines first.
 * @param limit - How many types to list.
 * @param enabled - Whether to read at all; a query of one type has nothing to list.
 * @returns The types and the state of their read.
 */
export function useLogEventTypes(
  filters: LogFilters,
  environment: string | null,
  order: EventTypeOrder,
  limit: number,
  enabled = true,
): LogEventTypesRead {
  const filtersKey = filtersToUrl(filters);
  const key = `${filtersKey}#${environment ?? ""}#${order}#${limit}`;
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const controller = new AbortController();
    const now = new Date();
    const read = filtersFromUrl(new URLSearchParams(filtersKey));
    const params = filtersToApiParams(read, now);
    params.set("sort", order);
    params.set("limit", String(limit));

    if (environment) {
      params.set("environment", environment);
    }

    api.logEventTypes(params, controller.signal).then(
      (types) => {
        if (!controller.signal.aborted) {
          setAnswer({ key, types, error: null });
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setAnswer({ key, types: null, error: failure instanceof Error ? failure.message : String(failure) });
        }
      },
    );

    return () => controller.abort();
  }, [filtersKey, environment, order, limit, key, enabled]);

  const current = answer?.key === key ? answer : null;

  return { types: current?.types ?? null, loading: current === null, error: current?.error ?? null };
}
