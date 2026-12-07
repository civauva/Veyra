import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "../api/client";
import type { LogEntry, LogQueryRefusal, LogSummary } from "../api/types";
import { useViewMode } from "../ui/ViewToggle";
import { endsNow, filtersFromUrl, filtersToApiParams, filtersToUrl, timeWindow, type LogFilters } from "./logFilters";
import { refusalOf } from "./queryRefusal";

/** How often "Follow new" asks for new records. */
export const followIntervalMilliseconds = 5_000;

/** The answer to one search, remembered with the request it answers. */
interface SearchResult {
  /** The filters and refresh count the result belongs to; a different value means a newer search is running. */
  requestKey: string;
  /** The same without the refresh count: equal for every read of the same filters while following. */
  searchKey: string;
  /** How many pages are loaded; a read of the newest page while following keeps the older ones after the first. */
  pages: number;
  /** The end of the window. Later pages reuse it, so paging never skips or repeats records. */
  now: Date;
  /** The records loaded so far, newest first. */
  items: LogEntry[];
  /** The cursor of the next page; null on the last page. */
  nextCursor: string | null;
  /** Why the search failed; null when it did not. */
  error: string | null;
  /** Why the server refused the query instead of running it slowly, with hints (ADR 0060); null otherwise. */
  refusal: LogQueryRefusal | null;
}

/** The counts of one search, which arrive on their own so the list never waits for them. */
interface SummaryResult {
  /** The filters and refresh count the counts belong to. */
  requestKey: string;
  /** The counts for the histogram and the service filter; null when they could not be loaded. */
  summary: LogSummary | null;
}

/** What {@link useLogSearch} gives the Log Explorer. */
export interface LogSearch {
  /** The records loaded so far, newest first. Stays filled while a newer search runs, so the list does not flicker. */
  items: LogEntry[];
  /**
   * The histogram and service counts, or null before they arrive or when they failed. While a newer search counts,
   * the previous counts stay, so the histogram does not flicker.
   */
  summary: LogSummary | null;
  /** Whether the counts for the current filters are still on their way. */
  counting: boolean;
  /** Whether a search for the current filters is still running. */
  loading: boolean;
  /** Whether the next page is being loaded. */
  loadingMore: boolean;
  /** Whether more records exist beyond those loaded. */
  hasMore: boolean;
  /** Whether new records are looked for: following was asked for and the window ends now. */
  following: boolean;
  /** Why the search failed, or null. */
  error: string | null;
  /**
   * Why the server refused the query instead of running it slowly, and how to ask instead (ADR 0060); null when it
   * ran. The error then says the same in a sentence.
   */
  refusal: LogQueryRefusal | null;
  /** The start of the searched window. */
  from: Date;
  /** The end of the searched window. */
  to: Date;
  /** Loads the next page. Does nothing while one is loading or when none is left. */
  loadMore: () => void;
}

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/**
 * Searches logs for the filters, and searches again when they change or, while following, every five seconds.
 * Following reads only a window that ends now: a window of one's own, or the minute around a record, has nothing new
 * to follow. A read while following brings the newest page and keeps the older pages loaded below it, so "Load older"
 * goes on where it was. Earlier requests are cancelled, so a slow answer never replaces a newer one. The Simple view
 * asks the server to leave out the Veyra agent's own lines (ADR 0032), so it searches again when the view changes.
 *
 * @param filters - What the person chose.
 * @param follow - Whether to look for new records every {@link followIntervalMilliseconds} while the window ends now.
 * @param environment - Only records of this environment, the one chosen in the top bar; null for all.
 * @param limit - How many records a page holds; the usual page when left out. Explore's Simple view asks the server
 * for its short list of five (ADR 0058).
 * @returns The records, the counts, and the state of the search.
 */
export function useLogSearch(
  filters: LogFilters,
  follow: boolean,
  environment: string | null,
  limit?: number,
): LogSearch {
  // The URL form is a stable value for the effect: equal filters give an equal string, a new object does not matter.
  const filtersKey = filtersToUrl(filters);
  const environmentKey = environment ?? "";
  const [mode] = useViewMode();
  const simple = mode === "simple";
  const [refreshes, setRefreshes] = useState(0);
  const following = follow && endsNow(filters);
  const searchKey = `${filtersKey}#${environmentKey}#${mode}#${limit ?? ""}`;
  const requestKey = `${searchKey}#${refreshes}`;
  const [result, setResult] = useState<SearchResult | null>(null);
  const [summaryResult, setSummaryResult] = useState<SummaryResult | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  // Labels the window before the first answer arrives; later, the answer carries the end it searched up to.
  const [mountedAt] = useState(() => new Date());

  useEffect(() => {
    const controller = new AbortController();
    const now = new Date();
    const params = withLimit(
      withView(
        withEnvironment(filtersToApiParams(filtersFromUrl(new URLSearchParams(filtersKey)), now), environmentKey),
        simple,
      ),
      limit,
    );
    const summaryParams = new URLSearchParams(params);
    summaryParams.delete("limit");

    // The page and the counts are asked for together but shown as each arrives: counting a word search can take
    // longer than finding its newest records (ADR 0015), and the list must not wait for it.
    api.searchLogs(params, controller.signal).then(
      (page) => {
        if (!controller.signal.aborted) {
          setResult((current) =>
            current?.searchKey === searchKey && current.pages > 1 && current.error === null
              ? withOlderPages(current, page.items, requestKey, now)
              : {
                  requestKey,
                  searchKey,
                  pages: 1,
                  now,
                  items: page.items,
                  nextCursor: page.nextCursor,
                  error: null,
                  refusal: null,
                },
          );
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setResult({
            requestKey,
            searchKey,
            pages: 1,
            now,
            items: [],
            nextCursor: null,
            error: messageOf(failure),
            refusal: refusalOf(failure),
          });
        }
      },
    );
    api.summarizeLogs(summaryParams, controller.signal).then(
      (summary) => {
        if (!controller.signal.aborted) {
          setSummaryResult({ requestKey, summary });
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setSummaryResult({ requestKey, summary: null });
        }
      },
    );

    return () => controller.abort();
  }, [filtersKey, environmentKey, simple, limit, requestKey, searchKey]);

  useEffect(() => {
    if (!following) {
      return;
    }

    const timer = setInterval(() => setRefreshes((count) => count + 1), followIntervalMilliseconds);

    return () => clearInterval(timer);
  }, [following]);

  const loadMore = useCallback(() => {
    if (!result?.nextCursor || result.requestKey !== requestKey || loadingMoreRef.current) {
      return;
    }

    const cursor = result.nextCursor;
    const params = withLimit(
      withView(withEnvironment(filtersToApiParams(filters, result.now, cursor), environmentKey), simple),
      limit,
    );
    loadingMoreRef.current = true;
    setLoadingMore(true);

    api
      .searchLogs(params)
      .then((page) =>
        // A read of the newest page while following may land first; it keeps this cursor, so the page still fits.
        setResult((current) =>
          current?.searchKey === result.searchKey && current.nextCursor === cursor
            ? {
                ...current,
                items: [...current.items, ...page.items],
                nextCursor: page.nextCursor,
                pages: current.pages + 1,
              }
            : current,
        ),
      )
      .catch((failure: unknown) =>
        setResult((current) =>
          current?.searchKey === result.searchKey ? { ...current, error: messageOf(failure) } : current,
        ),
      )
      .finally(() => {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      });
  }, [filters, environmentKey, simple, limit, requestKey, result]);

  const window = timeWindow(filters, result?.now ?? mountedAt);

  return {
    items: result?.items ?? [],
    summary: summaryResult?.summary ?? null,
    counting: summaryResult?.requestKey !== requestKey,
    loading: result?.requestKey !== requestKey,
    loadingMore,
    hasMore: result?.nextCursor != null,
    following,
    error: result?.error ?? null,
    refusal: result?.refusal ?? null,
    from: window.from,
    to: window.to,
    loadMore,
  };
}

/**
 * The newest page read while following, with the older pages already loaded kept below it: the lines the new page
 * holds are left out of the older ones, and paging goes on from the oldest line loaded.
 *
 * @param current - What was loaded.
 * @param newest - The newest page, just read.
 * @param requestKey - The read the page answers.
 * @param now - The end of the window it was read up to.
 * @returns The newest page above the older lines.
 */
function withOlderPages(current: SearchResult, newest: LogEntry[], requestKey: string, now: Date): SearchResult {
  const read = new Set(newest.map((entry) => entry.id));

  return {
    ...current,
    requestKey,
    now,
    items: [...newest, ...current.items.filter((entry) => !read.has(entry.id))],
  };
}

/**
 * Marks a search as the Simple view's, which leaves out the Veyra agent's own lines on the server (ADR 0032).
 *
 * @param params - The search's parameters.
 * @param simple - Whether the Simple view is on.
 * @returns The parameters, with `simple=true` in the Simple view.
 */
export function withView(params: URLSearchParams, simple: boolean): URLSearchParams {
  if (simple) {
    params.set("simple", "true");
  }

  return params;
}

/** Asks for pages of another size than the usual one. */
function withLimit(params: URLSearchParams, limit: number | undefined): URLSearchParams {
  if (limit !== undefined) {
    params.set("limit", String(limit));
  }

  return params;
}

/** Narrows a search to one environment; an empty name leaves it across all of them. */
function withEnvironment(params: URLSearchParams, environment: string): URLSearchParams {
  if (environment) {
    params.set("environment", environment);
  }

  return params;
}
