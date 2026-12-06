import { useCallback, useState } from "react";
import { useSearchParams } from "react-router";

import { instrumentsApi, type LatencyMap, type RouteRow } from "../api/client";
import type { MetricRange, MetricRoute, RouteMark } from "../api/types";
import { keepView } from "../things/ThingParts";
import { BusyBox } from "../ui/BusyBox";
import {
  bandPick,
  DataTable,
  HeatMap,
  Instrument,
  InstrumentPair,
  PickChip,
  usePick,
  useSortParam,
  useSteps,
  type CellPick,
  type HeatCell,
  type TableColumn,
} from "../ui/instruments";
import { formatNumber } from "../ui/instruments/format";
import { bandOf, latencyHeat, noUpperBoundMs, pickWords } from "./latencyHeat";
import { formatRate, formatSeconds, formatShare } from "./metricFormat";
import { rangeWindow, rangeWords } from "./metricRange";
import { routeKey, routePagePath, routesPick, serverSort } from "./routeAddress";
import { formatPerMinute } from "./routeWords";
import { Sparkline } from "./Sparkline";
import { useMetricData } from "./useMetricData";
import "./routes.css";

/** The least width of one step of the heat map, so its cells stay big enough to point at. */
const heatPixelsPerStep = 14;

/** The steps of each route's sparkline: about one per 4 pixels of its cell. */
const sparkSteps = 30;

/** The order of the routes table when the address names none: the slowest first, as the read's default. */
const defaultSort = { key: "p95", direction: "desc" } as const;

/** Props for {@link ShortRoutes}. */
export interface ShortRoutesProps {
  /** The service. */
  service: string;
  /** The routes, in the server's order. */
  routes: MetricRoute[];
  /** What the list is, for its name. */
  label: string;
}

/** What a route's mark says in its row: why it is behind one of the service's open alerts (VEY-201). */
const markWords: Record<RouteMark, string> = { errors: "5xx", slow: "slow" };

/**
 * The short list of routes of a service's Simple part (ADR 0058), the server's own five or ten, each opening the
 * route's own page in the same range. A route behind one of the service's open alerts comes first, as the server
 * sends it, and says why: its 5xx share or its slowness (VEY-201).
 *
 * @param props - The service, its routes, and the list's name.
 */
export function ShortRoutes({ service, routes, label }: ShortRoutesProps) {
  const [params] = useSearchParams();
  const columns: TableColumn<MetricRoute>[] = [
    {
      key: "route",
      title: "Route",
      main: true,
      cell: (route) => (
        <>
          <code>{routeKey(route)}</code>
          {route.marks.map((mark) => (
            <span key={mark} className={`route-mark ${mark}`}>
              {markWords[mark]}
            </span>
          ))}
        </>
      ),
    },
    { key: "requests", title: "Requests", align: "end", cell: (route) => `${formatRate(route.requestsPerSecond)} /s` },
    {
      key: "p95",
      title: "p95",
      align: "end",
      cell: (route) => formatSeconds(route.p95Seconds),
    },
    {
      key: "errors",
      title: "5xx",
      align: "end",
      priority: 2,
      cell: (route) => (
        <span className={route.serverErrorRatio !== null && route.serverErrorRatio >= 0.01 ? "route-bad" : undefined}>
          {formatShare(route.serverErrorRatio)}
        </span>
      ),
    },
  ];

  return (
    <div className="routes-short">
      <DataTable
        label={label}
        columns={columns}
        rows={routes}
        rowKey={routeKey}
        sort={null}
        rowClass={(route) => (route.marks.length > 0 ? "route-marked" : undefined)}
        row={(route) => ({
          href: keepView(routePagePath(service, route), params),
          says: "Click to open the route",
        })}
      />
    </div>
  );
}

/** Props for {@link RoutesInstruments}. */
export interface RoutesInstrumentsProps {
  /** The service. */
  service: string;
  /** Its environment, or null for every one. */
  environment: string | null;
  /** The range the page shows. */
  range: MetricRange;
}

/**
 * The Advanced part of a service's Routes area (ADR 0058, sketch a1): every request's time as a heat map, and every
 * route in a table the server sorts, side by side from 1920 pixels. Dragging across the map, or opening a cell, picks a
 * window that filters the table and leaves the range alone; the chip clears it and "Use as range" makes it the range.
 * A route opens its own page with the pick as its box of requests. A pick that falls outside the range, as one left in
 * the address after the range changed, is ignored. A service that sends traces but no request durations has neither;
 * a sentence says why.
 *
 * @param props - The service, its environment, and the range.
 */
export function RoutesInstruments({ service, environment, range }: RoutesInstrumentsProps) {
  const [params] = useSearchParams();
  // A pick made in another range no longer narrows anything and leaves the address (ADR 0058); a preset's window is
  // placed at the time the page opened.
  const [openedAt] = useState(() => Date.now());
  const { pick, setPick, clear, asRange } = usePick(routesPick, "pick", { within: rangeWindow(range, openedAt) });
  const { sort: asked, sortHref } = useSortParam("sort", defaultSort);
  const order = serverSort(asked);
  // An order the read does not know, as typed into the address, shows as the default it gets.
  const sort = order === undefined ? defaultSort : asked;
  // The map asks for as many steps as it has room for, once its width is measured, so it reads once; a new width asks
  // again and keeps the map until the answer.
  const { ref, steps, measured } = useSteps<HTMLDivElement>(heatPixelsPerStep);
  const heat = useMetricData(
    `latency-map-${service}-${environment ?? ""}-${range}`,
    (signal) => instrumentsApi.latencyMap(service, range, { environment: environment ?? undefined, steps }, signal),
    { choices: String(steps), waiting: !measured },
  );
  const map = heat.data;
  // Picked cells are a window and a band of durations; the routes count only the requests in both (ADR 0058).
  const cells = pick !== null && pick.rows.length > 0;
  const band = cells && map ? bandOf(map.boundsMs, pick.rows) : null;
  const pickLowMs = band && band.low > 0 ? band.low : undefined;
  const pickHighMs = band && band.high < noUpperBoundMs ? band.high : undefined;
  const table = useMetricData(
    `routes-${service}-${environment ?? ""}-${range}`,
    (signal) =>
      instrumentsApi.serviceRoutes(
        service,
        range,
        {
          environment: environment ?? undefined,
          steps: sparkSteps,
          sort: order,
          pickFrom: pick?.from,
          pickTo: pick?.to,
          pickLowMs,
          pickHighMs,
        },
        signal,
      ),
    {
      choices: `${order ?? ""}|${pick?.from ?? ""}|${pick?.to ?? ""}|${pickLowMs ?? ""}|${pickHighMs ?? ""}`,
      // Cells name their durations by the map's rows, so the table waits for the map rather than asking twice.
      waiting: cells && !map && !heat.error && !heat.notFound,
    },
  );

  const routeLead = useCallback(
    (row: RouteRow) => {
      const path = keepView(routePagePath(service, row), params);
      const band = pick ? (map ? bandOf(map.boundsMs, pick.rows) : null) : null;
      // The heat map's pick goes along as the route's box of requests: its window, and its durations when it has rows.
      const box = pick
        ? bandPick.write({ from: pick.from, to: pick.to, low: band?.low ?? 0, high: band?.high ?? noUpperBoundMs })
        : null;

      return {
        href: box ? `${path}${path.includes("?") ? "&" : "?"}box=${encodeURIComponent(box)}` : path,
        says: "Click to open the route",
      };
    },
    [service, params, pick, map],
  );

  if (table.notFound || heat.notFound) {
    return (
      <p className="metrics-empty routes-none">
        {service} sends no request durations ({"http.server.request.duration"}), so the map of every request&apos;s time
        and the table of every route are missing. Its route pages still list its traced requests. The OpenTelemetry
        SDK&apos;s HTTP server instrumentation sends the durations.
      </p>
    );
  }

  const drawn = map ? latencyHeat(map) : null;
  const allRows = drawn?.rows.map((row) => row.key) ?? [];
  const shownPick: CellPick | null = pick && pick.rows.length === 0 ? { ...pick, rows: allRows } : pick;
  const total = table.data?.total ?? null;

  return (
    <InstrumentPair>
      <Instrument
        title="Every request's time"
        note={map ? `heat map · each cell counts requests in ${stepWords(map.bucketSeconds)}` : "heat map"}
        help={
          <>
            Every request of {service} {rangeWords(range, "over")}, by when it started and how long it took, from its
            request durations. A darker cell holds more requests; the dashed line is the 95th percentile of each step.
            Drag across cells, or open one, to list the routes in that window below; the range stays as it is. Use as
            range makes the picked window the range of every screen.
          </>
        }
        tools={pick && <PickChip label={pickWords(pick, map)} onClear={clear} onUseAsRange={asRange} />}
      >
        <div ref={ref} className="routes-heat">
          {heat.error && !map && <p className="metrics-error">The map could not be read: {heat.error}</p>}
          {!map && !heat.error && <BusyBox variant="inline" message="Reading every request's time…" />}
          {map && drawn && (
            <HeatMap
              title="Every request's time"
              columns={drawn.columns}
              rows={drawn.rows}
              counts={drawn.counts}
              line={drawn.line}
              format={(count) => `${formatNumber(count)} ${count === 1 ? "request" : "requests"}`}
              describe={(cell) => describeCell(cell, map)}
              cell={(cell) =>
                cell.count
                  ? {
                      onOpen: () => setPick({ from: cell.column.from, to: cell.column.to, rows: [cell.row.key] }),
                      says: "Click to list its routes",
                    }
                  : null
              }
              pick={shownPick}
              onPick={setPick}
              tallest={420}
            />
          )}
        </div>
      </Instrument>
      <Instrument
        title={total === null ? "Every route" : `All ${formatNumber(total)} ${total === 1 ? "route" : "routes"}`}
        note={
          cells
            ? "in the picked cells · sorted on the server"
            : pick
              ? "in the picked window · sorted on the server"
              : "sorted on the server"
        }
        help={
          <>
            Every route of {service}, at most 500, with its calls per minute, its share of 5xx answers, its 50th, 95th,
            and 99th percentiles, its 95th percentile over the range, and its share of the service&apos;s time. A
            heading sorts by its column on the server. A pick on the map narrows the figures to its window, and picked
            cells to their durations too. A route opens its own page.
          </>
        }
      >
        {table.error && !table.data && <p className="metrics-error">The routes could not be read: {table.error}</p>}
        {!table.data && !table.error && <BusyBox variant="inline" message="Reading the routes…" />}
        {table.data && (
          <DataTable
            label={`Routes of ${service}`}
            columns={routeColumns}
            rows={table.data.routes}
            rowKey={routeKey}
            row={routeLead}
            sort={sort}
            sortHref={sortHref}
            empty={<p className="metrics-empty">No route answered a request in this window.</p>}
          />
        )}
      </Instrument>
    </InstrumentPair>
  );
}

/** The columns of the table of every route; each key is the read's sort name. */
const routeColumns: TableColumn<RouteRow>[] = [
  { key: "route", title: "Route", main: true, firstDirection: "asc", cell: (row) => <code>{routeKey(row)}</code> },
  { key: "requests", title: "Calls/min", align: "end", cell: (row) => formatPerMinute(row.requestsPerMinute) },
  {
    key: "errors",
    title: "Errors",
    align: "end",
    priority: 2,
    cell: (row) => (
      <span className={row.errorRatio !== null && row.errorRatio >= 0.01 ? "route-bad" : undefined}>
        {formatShare(row.errorRatio)}
      </span>
    ),
  },
  { key: "p50", title: "p50", align: "end", priority: 3, cell: (row) => durationOf(row.p50Ms) },
  {
    key: "p95",
    title: "p95",
    align: "end",
    cell: (row) => <span className={slower(row) ? "route-warn" : undefined}>{durationOf(row.p95Ms)}</span>,
  },
  { key: "p99", title: "p99", align: "end", priority: 2, cell: (row) => durationOf(row.p99Ms) },
  {
    key: "line",
    title: "p95 over the range",
    sortable: false,
    priority: 3,
    cell: (row) => (
      <span className="routes-spark">
        <Sparkline line={row.p95} color={slower(row) ? "var(--warning-fg)" : "var(--accent)"} />
      </span>
    ),
  },
  {
    key: "share",
    title: "Share of time",
    priority: 2,
    cell: (row) => (
      <span className="routes-share">
        <span className="routes-share-track" aria-hidden="true">
          <span style={{ width: `${Math.round((row.shareOfTime ?? 0) * 100)}%` }} />
        </span>
        {formatShare(row.shareOfTime)}
      </span>
    ),
  },
];

/** Whether a route's p95 is half as slow again as in the period before. */
function slower(row: RouteRow): boolean {
  return row.p95Ms !== null && row.usualP95Ms !== null && row.usualP95Ms > 0 && row.p95Ms >= row.usualP95Ms * 1.5;
}

/** A duration in milliseconds, or a dash. */
function durationOf(milliseconds: number | null): string {
  return milliseconds === null ? "—" : formatSeconds(milliseconds / 1000);
}

/** A cell's share of its step, for the readout. */
function describeCell(cell: HeatCell, map: LatencyMap): string[] {
  const column = map.columns[cell.columnIndex];

  if (!column || !cell.count || column.requests === 0) {
    return [];
  }

  return [`${Math.round((cell.count / column.requests) * 100)}% of the step's requests`];
}

/** A step's width in words. */
function stepWords(seconds: number): string {
  if (seconds >= 3600) {
    return seconds === 3600 ? "an hour" : `${seconds / 3600} hours`;
  }

  return seconds === 60 ? "a minute" : `${Math.round(seconds / 60)} minutes`;
}
