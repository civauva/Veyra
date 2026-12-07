import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { LogGroups, LogQueryRefusal } from "../api/types";
import { useViewMode } from "../ui/ViewToggle";
import { endsNow, filtersFromUrl, filtersToApiParams, filtersToUrl, timeWindow, type LogFilters } from "./logFilters";
import { refusalOf } from "./queryRefusal";
import { followIntervalMilliseconds, withView } from "./useLogSearch";

/** What {@link useLogGroups} gives the screen. */
export interface LogGroupsRead {
  /** The grouping; null while it is read the first time, or when the read failed. */
  groups: LogGroups | null;
  /** Whether a read is under way. */
  loading: boolean;
  /** Why the read failed; null when it did not. */
  error: string | null;
  /** Why the server refused the grouping and how to narrow it; null when it did not. */
  refusal: LogQueryRefusal | null;
  /** The start of the window read. */
  from: Date;
  /** The end of the window read. */
  to: Date;
}

/** One answer, with the request it answers, so an answer to an older request is never shown for a newer one. */
interface Answer {
  key: string;
  groups: LogGroups | null;
  error: string | null;
  refusal: LogQueryRefusal | null;
  from: Date;
  to: Date;
}

/**
 * Counts the lines a query finds by the fields of its stage (ADR 0060 section 8), and counts again when the filters
 * change or, while following a window that ends now, every few seconds. The server picks the counts or the lines and
 * refuses a grouping that would read too many lines; the browser never counts.
 *
 * @param filters - What the person chose; the query carries the stage.
 * @param environment - Only lines of this environment, the one chosen in the top bar; null for all.
 * @param follow - Whether to count again every few seconds while the window ends now.
 * @returns The grouping and the state of its read.
 */
export function useLogGroups(filters: LogFilters, environment: string | null, follow: boolean): LogGroupsRead {
  const filtersKey = filtersToUrl(filters);
  const [mode] = useViewMode();
  const simple = mode === "simple";
  const [refreshes, setRefreshes] = useState(0);
  const following = follow && endsNow(filters);
  const base = `${filtersKey}#${environment ?? ""}#${mode}#`;
  const key = `${base}${refreshes}`;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [mountedAt] = useState(() => new Date());

  useEffect(() => {
    const controller = new AbortController();
    const now = new Date();
    const read = filtersFromUrl(new URLSearchParams(filtersKey));
    const window = timeWindow(read, now);
    const params = withView(filtersToApiParams(read, now), simple);
    params.delete("limit");

    if (environment) {
      params.set("environment", environment);
    }

    api.logGroups(params, controller.signal).then(
      (groups) => {
        if (!controller.signal.aborted) {
          setAnswer({ key, groups, error: null, refusal: null, ...window });
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setAnswer({
            key,
            groups: null,
            error: failure instanceof Error ? failure.message : String(failure),
            refusal: refusalOf(failure),
            ...window,
          });
        }
      },
    );

    return () => controller.abort();
  }, [filtersKey, environment, simple, key]);

  useEffect(() => {
    if (!following) {
      return;
    }

    const timer = setInterval(() => setRefreshes((count) => count + 1), followIntervalMilliseconds);

    return () => clearInterval(timer);
  }, [following]);

  const current = answer?.key === key ? answer : null;
  // While following, the last grouping of the same query stays until the next one arrives.
  const kept = current ?? (following && answer?.key.startsWith(base) ? answer : null);
  const fallback = timeWindow(filters, mountedAt);

  return {
    groups: kept?.groups ?? null,
    loading: current === null,
    error: kept?.error ?? null,
    refusal: kept?.refusal ?? null,
    from: kept?.from ?? fallback.from,
    to: kept?.to ?? fallback.to,
  };
}
