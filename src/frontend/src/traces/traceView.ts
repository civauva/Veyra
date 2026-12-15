import { useCallback } from "react";
import { useSearchParams } from "react-router";

import type { TraceSpan } from "../api/types";
import { exploreWith } from "../explore/exploreAddress";
import { termText } from "../logs/queryText";
import { routePagePath } from "../metrics/routeAddress";
import { carryTime } from "../time/carryTime";
import { readDrill, writeDrill } from "./drillSteps";
import { isHidden } from "../ui/hidden";
import type { WaterfallZoom } from "../ui/instruments";

/** How far before and after a trace the traces with one of its attributes are looked for, without a range. */
const aroundTraceMs = 60 * 60_000;

/**
 * A waterfall's zoom as the address writes it: the shares of the trace it shows, as `0.3~0.92`.
 *
 * @param zoom - The window.
 * @returns Its value.
 */
export function writeZoom(zoom: WaterfallZoom): string {
  const share = (value: number) => String(Number(value.toFixed(4)));

  return `${share(zoom.from)}~${share(zoom.to)}`;
}

/**
 * A zoom read back from the address.
 *
 * @param value - As {@link writeZoom} writes it, or null.
 * @returns The window, or null for the whole trace and for anything that is not a window.
 */
export function readZoom(value: string | null): WaterfallZoom | null {
  const [from, to, ...rest] = (value ?? "").split("~").map(Number);

  if (
    from === undefined ||
    to === undefined ||
    rest.length > 0 ||
    !Number.isFinite(from) ||
    !Number.isFinite(to) ||
    from < 0 ||
    to > 1 ||
    from >= to
  ) {
    return null;
  }

  return { from, to };
}

/** What {@link useTraceView} gives a trace's screen. */
export interface TraceView {
  /**
   * The span shown beside the waterfall as the address names it: its ID, an empty string when the person closed it,
   * or null when the address names none and the screen shows the one it opens on.
   */
  span: string | null;
  /** Shows a span beside the waterfall, or none for null, and keeps it in the address. */
  setSpan: (spanId: string | null) => void;
  /** The keys picked in where the time went (ADR 0086), the click's layer first; none while it shows the click. */
  drill: string[];
  /** Picks a path in where the time went; each pick is a step of the history, so Back walks it back. */
  setDrill: (path: string[]) => void;
  /** The waterfall's zoom, or null for the whole trace. */
  zoom: WaterfallZoom | null;
  /** Zooms the waterfall, and keeps the window in the address. */
  setZoom: (zoom: WaterfallZoom | null) => void;
}

/**
 * A trace's view in the address (ADR 0058, "The address holds the view"): the span opened beside the waterfall, as
 * `span`, the waterfall's zoom, as `zoom`, and the path drilled into where the time went, as `drill`. A reload and a
 * shared link show the same view. A span or a zoom replaces the address, so Back leaves the trace in one step; each
 * step of the drill adds one, so Back walks the drill back the way the person came.
 *
 * @returns The span, the zoom, the drill, and the ways to change them.
 */
export function useTraceView(): TraceView {
  const [params, setParams] = useSearchParams();

  const set = useCallback(
    (name: string, value: string | null) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);

          if (value === null) {
            next.delete(name);
          } else {
            next.set(name, value);
          }

          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  return {
    span: params.get("span"),
    setSpan: useCallback((spanId: string | null) => set("span", spanId ?? ""), [set]),
    zoom: readZoom(params.get("zoom")),
    setZoom: useCallback((zoom: WaterfallZoom | null) => set("zoom", zoom ? writeZoom(zoom) : null), [set]),
    drill: readDrill(params.get("drill")),
    setDrill: useCallback(
      (path: string[]) =>
        setParams((current) => {
          const next = new URLSearchParams(current);
          const value = writeDrill(path);

          if (value === null) {
            next.delete("drill");
          } else {
            next.set("drill", value);
          }

          return next;
        }),
      [setParams],
    ),
  };
}

/**
 * Where an attribute's value leads (ADR 0058, "Drilling in"): Explore's traces with `key:value` as the query, in the
 * range the address holds, or else in the hours around the trace, so the traces found are of the same time. A span's
 * attribute is on spans, not on log lines, so the traces that carry it are what it leads to (VEY-217).
 *
 * @param key - The attribute's name.
 * @param value - Its value.
 * @param params - The trace's address.
 * @param trace - When the trace started and ended, in milliseconds since the epoch.
 * @returns The address, or null for a value the person's teams hide (ADR 0047), as searching for the words in its place
 *   finds nothing it means.
 */
export function attributeHref(
  key: string,
  value: string,
  params: URLSearchParams,
  trace: { start: number; end: number },
): string | null {
  if (isHidden(value)) {
    return null;
  }

  const query = new URLSearchParams({ q: termText("attribute", value, ":", key) });

  if (!params.has("range") && !(params.has("from") && params.has("to"))) {
    query.set("from", new Date(trace.start - aroundTraceMs).toISOString());
    query.set("to", new Date(trace.end + aroundTraceMs).toISOString());
  }

  return carryTime(exploreWith("traces", query), params);
}

/**
 * The route a server span answered, whose page lists the requests like it.
 *
 * @param span - The span.
 * @param params - The trace's address, for the range.
 * @returns The route's page, or null when the span did not answer an HTTP route.
 */
export function routeOfSpan(span: TraceSpan, params: URLSearchParams): string | null {
  const route = span.attributes["http.route"];

  if (span.kind !== "Server" || !route) {
    return null;
  }

  const method = span.attributes["http.request.method"] ?? span.attributes["http.method"] ?? null;

  return inEnvironment(carryTime(routePagePath(span.service, { method, route }), params), span.environment);
}

/**
 * The page of the service that sent a span, in the span's environment and the range the address holds.
 *
 * @param span - The span.
 * @param params - The trace's address, for the range.
 * @returns The service's page.
 */
export function serviceOfSpan(span: TraceSpan, params: URLSearchParams): string {
  return inEnvironment(carryTime(`/services/${encodeURIComponent(span.service)}`, params), span.environment);
}

/** A path with the environment a span came from, so the page shows the same one. */
function inEnvironment(path: string, environment: string | null): string {
  if (!environment) {
    return path;
  }

  return `${path}${path.includes("?") ? "&" : "?"}environment=${encodeURIComponent(environment)}`;
}
