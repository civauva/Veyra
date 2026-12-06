import { useCallback, useEffect, useState } from "react";

import { api, ApiError } from "../api/client";
import { useRefreshEvery } from "../app/shellContext";
import type { TraceDurations, TraceItem, TraceService, TracesSummary } from "../api/types";
import type { BandPick } from "../ui/instruments";
import { filtersToApiParams, narrowToBox, type TraceFilters } from "./traceFilters";

/** How often a window that ends now looks again. Spans arrive within seconds, but the list need not move under the eye. */
const refreshMilliseconds = 30_000;

/** What {@link useTraceList} returns. */
export interface TraceList {
  /** The traces loaded so far, newest first; null before the first page arrives. */
  items: TraceItem[] | null;
  /** The chart's points and the 95th percentile; null before they arrive. */
  durations: TraceDurations | null;
  /** The services of the window, most traces first, or the slowest p95 first when asked for. */
  services: TraceService[];
  /** The figures of the window under the filters, when asked for; null before they arrive or when not asked for. */
  summary: TracesSummary | null;
  /**
   * How many of the newest traces of the window the list or the figures were read among, when they are ordered or
   * filtered by span count and the window held more (VEY-165); null when the whole window was read.
   */
  newestRead: number | null;
  /** Whether older traces can be loaded. */
  hasOlder: boolean;
  /** Whether a request is running. */
  loading: boolean;
  /** Why the latest request failed, or null. */
  error: string | null;
  /** The window the list shows. */
  now: Date;
  /** Loads the next page of older traces. */
  loadOlder: () => void;
}

/** What a trace screen asks for beside the list, the chart, and the services. */
export interface TraceListOptions {
  /** Whether to ask for the window's figures too (ADR 0029). */
  summary?: boolean;
  /** Whether to ask for the services slowest p95 first, as a panel of the slowest services shows them. */
  slowest?: boolean;
  /** How many traces a page holds, as Explore's Simple view asks for its short list (ADR 0058); the server's page when left out. */
  limit?: number;
  /** A box drawn on the duration chart, which narrows the list alone on the server (ADR 0058); null for none. */
  box?: BandPick | null;
}

/**
 * Loads the trace list, its duration chart, and the services of the window for the chosen filters, and the window's
 * figures when asked. They share one window, so the chart, the figures, and the list agree. A window that ends now
 * looks again every 30 seconds. Only the list is asked for in the chosen order, and only the list reads a box drawn on
 * the chart; the services leave the service filter out, so every service stays to pick from.
 *
 * @param filters - What the person chose.
 * @param environment - The environment chosen in the top bar, or null for all.
 * @param options - What else to ask for.
 * @returns The list, the chart, the services, the figures, and how to load older traces.
 */
export function useTraceList(
  filters: TraceFilters,
  environment: string | null,
  options: TraceListOptions = {},
): TraceList {
  const picked = filters.from !== null && filters.to !== null;
  const withSummary = options.summary === true;
  const slowest = options.slowest === true;
  const limit = options.limit ?? null;
  const box = options.box ?? null;
  const boxKey = box ? `${box.from}~${box.to}~${box.low}~${box.high}` : "";
  const key = `${JSON.stringify(filters)}#${environment ?? ""}#${withSummary}#${slowest}#${limit ?? ""}#${boxKey}`;
  const [tick, setTick] = useState(0);
  const [state, setState] = useState(() => initial(key));

  // Other filters start from nothing; a refresh keeps what is on screen until the new answer replaces it.
  if (state.key !== key) {
    setState({ ...initial(key), tick });
  } else if (state.tick !== tick) {
    setState((previous) => ({ ...previous, tick, loading: true }));
  }

  // The shell's refresh interval, or the list's own outside a shell (ADR 0022).
  const every = useRefreshEvery(refreshMilliseconds);

  useEffect(() => {
    if (picked || every === null) {
      return undefined;
    }

    const timer = window.setInterval(() => setTick((value) => value + 1), every);

    return () => window.clearInterval(timer);
  }, [picked, every]);

  useEffect(() => {
    const controller = new AbortController();
    const now = new Date();
    const params = paged(narrowToBox(filtersToApiParams(filters, now, environment), box), limit);
    // The order is the list's alone; the chart, the services, and the figures read the same traces in any order.
    const unordered = filtersToApiParams({ ...filters, order: "newest" }, now, environment);
    const servicesParams = filtersToApiParams({ ...filters, services: [], order: "newest" }, now, environment);

    if (slowest) {
      servicesParams.set("order", "slowest");
    }

    Promise.all([
      api.listTraces(params, controller.signal),
      api.traceDurations(unordered, controller.signal),
      api.traceServices(servicesParams, controller.signal),
      withSummary ? api.traceSummary(unordered, controller.signal) : Promise.resolve(null),
    ]).then(
      ([page, durations, services, summary]) =>
        setState((previous) => ({
          ...previous,
          now,
          items: page.items,
          cursor: page.nextCursor,
          newestRead: page.newestRead ?? summary?.newestRead ?? null,
          durations,
          services,
          summary,
          loading: false,
          error: null,
        })),
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setState((previous) => ({ ...previous, loading: false, error: message(error) }));
        }
      },
    );

    return () => controller.abort();
    // The key stands for the filters and the environment; tick asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);

  const loadOlder = useCallback(() => {
    if (state.cursor === null || state.loading) {
      return;
    }

    setState((previous) => ({ ...previous, loading: true }));
    api
      .listTraces(paged(narrowToBox(filtersToApiParams(filters, state.now, environment, state.cursor), box), limit))
      .then(
        (page) =>
          setState((previous) => ({
            ...previous,
            items: [...(previous.items ?? []), ...page.items],
            cursor: page.nextCursor,
            loading: false,
          })),
        (error: unknown) => setState((previous) => ({ ...previous, loading: false, error: message(error) })),
      );
  }, [filters, environment, limit, box, state.cursor, state.loading, state.now]);

  return {
    items: state.items,
    durations: state.durations,
    services: state.services,
    summary: state.summary,
    newestRead: state.newestRead,
    hasOlder: state.cursor !== null,
    loading: state.loading,
    error: state.error,
    now: state.now,
    loadOlder,
  };
}

/**
 * The list's parameters with the page size asked for, when one is.
 *
 * @param params - The list's parameters.
 * @param limit - The page size, or null for the server's.
 * @returns The parameters.
 */
function paged(params: URLSearchParams, limit: number | null): URLSearchParams {
  if (limit !== null) {
    params.set("limit", String(limit));
  }

  return params;
}

function initial(key: string) {
  return {
    key,
    tick: 0,
    now: new Date(),
    items: null as TraceItem[] | null,
    cursor: null as string | null,
    newestRead: null as number | null,
    durations: null as TraceDurations | null,
    services: [] as TraceService[],
    summary: null as TracesSummary | null,
    loading: true,
    error: null as string | null,
  };
}

function message(error: unknown): string {
  return error instanceof ApiError ? error.message : "Veyra could not be reached.";
}
