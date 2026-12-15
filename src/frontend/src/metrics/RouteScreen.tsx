import { useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import {
  instrumentsApi,
  type RequestPoints,
  type RouteFigures,
  type RouteRequest,
  type RouteTime,
  type TimePart,
} from "../api/client";
import type { MetricRange } from "../api/types";
import { useShell } from "../app/shellContext";
import { keepView } from "../things/ThingParts";
import { carryTime } from "../time/carryTime";
import { zoneParts } from "../time/zone";
import { BusyBox } from "../ui/BusyBox";
import { HelpTip } from "../ui/HelpTip";
import {
  bandPick,
  DataTable,
  DotChart,
  formatMs,
  Instrument,
  InstrumentPair,
  PickChip,
  RankedBars,
  usePick,
  type BandPick,
  type Lead,
  type RankedItem,
  type TableColumn,
} from "../ui/instruments";
import { clockOf, formatNumber } from "../ui/instruments/format";
import { ScreenBar } from "../ui/ScreenBar";
import { useHashPulse } from "../ui/useHashPulse";
import { useViewMode } from "../ui/ViewToggle";
import { BlockPage } from "./BlockPage";
import { noUpperBoundMs } from "./latencyHeat";
import { formatShare } from "./metricFormat";
import { parentCrumbs, rangeOf, rangeWindow, rangeWords, withRange } from "./metricRange";
import { RangePicker } from "./RangePicker";
import { readRouteKey, routeKey, routePagePath, type RouteName } from "./routeAddress";
import { formatPerMinute, grownPart, partDetail, partName, routeSentence, waitingFigure } from "./routeWords";
import { ServiceHead, useServiceThing } from "./ServiceHead";
import { exploreTraces, hostLead, statementLead } from "./callLeads";
import { useWatchedHosts } from "./useWatchedHosts";
import { FigureTile } from "./database/FigureTile";
import { useMetricData } from "./useMetricData";
import { useAssistantPage } from "../assistant";
import { routeAssistant } from "./RouteScreen.assistant";
import "./metrics.css";
import "./routes.css";

/** How the slowest requests are listed, as the address keeps it. */
type RequestOrder = "slowest" | "failed" | "newest";

/** The orders of the slowest requests, in the order their buttons show. */
const requestOrders: { id: RequestOrder; label: string }[] = [
  { id: "slowest", label: "Slowest" },
  { id: "failed", label: "Failed" },
  { id: "newest", label: "Newest" },
];

/** How many requests the list shows. */
const listedRequests = 20;

/**
 * A route's own page (ADR 0058, "Items", sketch a2), under its service at `/services/:service/routes/:route`: the
 * service's row and strip with Routes marked, the trail, and the way back. Simple and Advanced start alike with the
 * route's sentence and four figures; Advanced adds each request as a dot, where a request's time goes against usual,
 * and the slowest requests. A dot or a row opens its trace; a box drawn on the dots lists the requests in it.
 */
export function RouteScreen() {
  const { trailParents } = useShell();
  const { service = "", route: key = "" } = useParams();
  const name = readRouteKey(key);
  const [params, setParams] = useSearchParams();
  const range = rangeOf(params);
  const environment = params.get("environment");
  const [mode] = useViewMode();
  const advanced = mode === "advanced";
  const thing = useServiceThing(service, environment);
  const which = `${service}-${environment ?? ""}-${key}-${range}`;
  const everyPart = params.get("parts") === "all";
  const figures = useMetricData(`route-${which}`, (signal) =>
    instrumentsApi.serviceRoute(
      service,
      name.route,
      range,
      { environment: environment ?? undefined, method: name.method ?? undefined },
      signal,
    ),
  );
  const time = useMetricData(
    `route-time-${which}`,
    (signal) =>
      instrumentsApi.routeTime(
        {
          service,
          route: name.route,
          method: name.method ?? undefined,
          environment: environment ?? undefined,
          ...rangeWindow(range, Date.now()),
        },
        signal,
        everyPart ? "all" : undefined,
      ),
    { choices: everyPart ? "all" : "" },
  );
  const routes = keepView(thing.pathOf("routes"), params);
  const sentence = routeSentence(key, service, figures.data, time.data);
  const row = figures.data?.row ?? null;
  const slower =
    row?.p95Ms != null && row.usualP95Ms != null && row.usualP95Ms > 0 && row.p95Ms >= row.usualP95Ms * 1.5;
  const explained = useMemo(
    () => (figures.data ? { service, route: key, figures: figures.data } : null),
    [service, key, figures.data],
  );

  useAssistantPage(routeAssistant, explained, null);

  return (
    <main className="metrics" data-view={mode}>
      <ScreenBar
        trail={[
          ...parentCrumbs(trailParents?.service, range, "Services", "metrics-services"),
          { label: service, to: keepView(thing.base, params) },
          { label: "Routes", to: routes },
          { label: key },
        ]}
        view
      >
        <RangePicker value={range} onChange={(next) => setParams(withRange(params, next), { replace: true })} />
      </ScreenBar>
      <BlockPage
        kind="service"
        name={service}
        alerts={thing.alerts}
        area="routes"
        areaLabel="Routes"
        head={<ServiceHead service={service} thing={thing} open="routes" />}
      >
        <section className="route-page" aria-labelledby="route-title">
          <header className="route-page-head" data-assistant-part="state">
            <Link className="route-back" to={routes}>
              ← All routes
            </Link>
            <h2 id="route-title">
              <code>{key}</code>
            </h2>
            {slower && <span className="route-chip warn">Slower</span>}
            <HelpTip label={key}>
              One route of {service} {rangeWords(range, "over")}: how fast it answers and how often it fails against the
              period of equal length before, from its request durations, and where a request&apos;s time goes, from its
              traces. The Advanced view adds every request as a dot, where the time goes against usual, and the slowest
              requests.
            </HelpTip>
          </header>
          {figures.error && !figures.data && (
            <p className="metrics-error" role="alert">
              The route&apos;s figures could not be read: {figures.error}
            </p>
          )}
          <p className="route-sentence" data-assistant-part="sentence">
            {sentence}
          </p>
          {figures.notFound && (
            <p className="metrics-empty">
              {service} sends no request durations for this route {rangeWords(range, "within")}, so its figures are
              missing; what its traces say is below. The OpenTelemetry SDK&apos;s HTTP server instrumentation sends
              them.
            </p>
          )}
          {!figures.data && !figures.notFound && !figures.error && (
            <BusyBox variant="inline" message="Reading the route…" />
          )}
          {figures.data && (
            <RouteFiguresStrip
              service={service}
              name={name}
              figures={figures.data}
              time={time.data}
              advanced={advanced}
            />
          )}

          {advanced && (
            <RouteInstruments service={service} name={name} environment={environment} range={range} time={time.data} />
          )}
        </section>
      </BlockPage>
    </main>
  );
}

/** Props for {@link RouteFiguresStrip}. */
interface RouteFiguresStripProps {
  /** The service. */
  service: string;
  /** The route, for the traces a figure opens in Simple. */
  name: RouteName;
  /** The route's figures. */
  figures: RouteFigures;
  /** Where its time goes, for the fourth figure; null while read. */
  time: RouteTime | null;
  /** Whether the Advanced view shows the instruments the figures open. */
  advanced: boolean;
}

/**
 * The route's four figures, each against usual. In Advanced each opens the instrument it sums up; Simple has not those
 * instruments, so each opens the route's traces in Explore instead (VEY-242), the failed or the slowest first where
 * that is what the figure is about, in the same time and environment.
 */
function RouteFiguresStrip({ service, name, figures, time, advanced }: RouteFiguresStripProps) {
  const [params] = useSearchParams();
  const { row, usualErrorRatio } = figures;
  const waiting = waitingFigure(time);
  const to = (anchor: string, order?: RequestOrder) => {
    const next = new URLSearchParams(params);

    if (order) {
      next.set("requests", order);
    }

    return `?${next.toString()}#${anchor}`;
  };
  const traces = (extra: Record<string, string>) => {
    const [path, query = ""] = exploreTraces({ service, route: name }, params).split("?");
    const next = new URLSearchParams(query);

    for (const [key, value] of Object.entries(extra)) {
      next.set(key, value);
    }

    return `${path}?${next.toString()}`;
  };
  // Every figure opens what is behind it (ADR 0058): its instrument in Advanced, the route's traces in Simple.
  const lead = (href: string, says: string, simple: { extra: Record<string, string>; says: string }) =>
    advanced ? { href, says } : { href: traces(simple.extra), says: simple.says };
  const slow = row.p95Ms !== null && row.usualP95Ms !== null && row.p95Ms >= row.usualP95Ms * 1.5;

  return (
    <section className="database-tiles route-figures" aria-label="Key figures" data-assistant-part="figures">
      <FigureTile
        label="Calls"
        help="Requests per minute the route answered over the range, against the period of equal length before."
        value={`${formatPerMinute(row.requestsPerMinute)}/min`}
        note={`usual ${formatPerMinute(row.usualRequestsPerMinute)}`}
        lead={lead(to("requests", "newest"), "See its requests", { extra: {}, says: "See its traces" })}
      />
      <FigureTile
        label="Errors"
        help="The share of its requests answered with a 5xx status, an error on the server. It turns red from 1%."
        value={formatShare(row.errorRatio)}
        note={`usual ${formatShare(usualErrorRatio)}`}
        bad={row.errorRatio !== null && row.errorRatio >= 0.01}
        lead={lead(to("requests", "failed"), "See the failed ones", {
          extra: { show: "failed" },
          says: "See the failed ones",
        })}
      />
      <FigureTile
        label="p95"
        help="95 of every 100 of its requests took this long or less, against the period before. It turns amber at half as slow again."
        value={row.p95Ms === null ? "—" : formatMs(row.p95Ms)}
        note={`usual ${row.usualP95Ms === null ? "—" : formatMs(row.usualP95Ms)}`}
        warn={slow}
        lead={lead(to("each-request"), "See each request", {
          extra: { order: "-duration" },
          says: "See the slowest",
        })}
      />
      <FigureTile
        label={waiting?.label ?? "Waiting on calls"}
        help="The share of an average request's time spent waiting on what it calls most, from its newest traces, against the period before."
        value={waiting ? formatShare(waiting.share) : "—"}
        note={`usual ${waiting ? formatShare(waiting.usual) : "—"}`}
        lead={lead(to("time"), "See where its time goes", {
          extra: { order: "-duration" },
          says: "See its slowest traces",
        })}
      />
    </section>
  );
}

/** Props for {@link RouteInstruments}. */
interface RouteInstrumentsProps {
  /** The service. */
  service: string;
  /** The route. */
  name: RouteName;
  /** The environment, or null. */
  environment: string | null;
  /** The range. */
  range: MetricRange;
  /** Where its time goes; null while read or when nothing was traced. */
  time: RouteTime | null;
}

/**
 * The window the requests are listed over: a box's, or the range's as it stands when asked.
 *
 * @param box - The box, or null.
 * @param range - The range.
 * @returns Its start and end.
 */
function requestsWindow(box: BandPick | null, range: MetricRange): { from: string; to: string } {
  return box ? { from: box.from, to: box.to } : rangeWindow(range, Date.now());
}

/** The route's Advanced part: the dots and where the time goes side by side from 1920 pixels, then the requests. */
function RouteInstruments({ service, name, environment, range, time }: RouteInstrumentsProps) {
  const [params, setParams] = useSearchParams();
  // A box drawn in another range no longer narrows anything and leaves the address (ADR 0058); a preset's window is
  // placed at the time the page opened.
  const [openedAt] = useState(() => Date.now());
  const { pick, setPick, clear, asRange } = usePick(bandPick, "box", { within: rangeWindow(range, openedAt) });
  const order = readOrder(params.get("requests"));
  const which = `${service}-${environment ?? ""}-${routeKey(name)}-${range}`;
  const query = {
    service,
    route: name.route,
    method: name.method ?? undefined,
    environment: environment ?? undefined,
  };
  const points = useMetricData(`route-points-${which}`, async (signal) => {
    const window = rangeWindow(range, Date.now());

    return { window, read: await instrumentsApi.routeRequestPoints({ ...query, ...window }, signal) };
  });
  const requests = useMetricData(
    `route-requests-${which}`,
    async (signal) => {
      const window = requestsWindow(pick, range);

      return instrumentsApi.routeRequests(
        {
          ...query,
          ...window,
          minDurationMs: pick && pick.low > 0 ? Math.floor(pick.low) : undefined,
          maxDurationMs: pick && pick.high < noUpperBoundMs ? Math.ceil(pick.high) : undefined,
          failed: order === "failed",
          order: order === "newest" ? "newest" : "slowest",
          limit: listedRequests,
        },
        signal,
      );
    },
    { choices: `${order}|${pick ? bandPick.write(pick) : ""}` },
  );
  const requestsCard = useRef<HTMLDivElement>(null);
  const dotsCard = useRef<HTMLDivElement>(null);
  const timeCard = useRef<HTMLDivElement>(null);

  useHashPulse("requests", requestsCard, requests.data !== null);
  useHashPulse("each-request", dotsCard, points.data !== null);
  useHashPulse("time", timeCard, time !== null);

  // A request opens its trace on its own span, the route's server span, beside the waterfall.
  const traceLead = (traceId: string, spanId: string, start: string): Lead => ({
    href: carryTime(
      `/traces/${encodeURIComponent(traceId)}?${new URLSearchParams({ at: start, span: spanId }).toString()}`,
      params,
    ),
    says: "Click to open the trace",
  });
  const pointsById = new Map((points.data?.read.points ?? []).map((point) => [point.spanId, point]));
  const watched = useWatchedHosts(
    (time?.parts ?? []).filter((part) => part.kind === "host").map((part) => part.target),
  );
  const showEveryPart = () =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);

        next.set("parts", "all");

        return next;
      },
      { replace: true },
    );
  const ownRequests = (() => {
    const next = new URLSearchParams(params);

    next.delete("requests");

    return `?${next.toString()}#requests`;
  })();
  const allTraces = exploreTraces({ service, route: name, box: pick }, params);

  return (
    <>
      <p className="route-advanced">
        <span>Advanced</span> The same route, every request and every part of its time.
      </p>
      <InstrumentPair columns="minmax(0, 3fr) minmax(0, 2fr)">
        <div id="each-request" ref={dotsCard} tabIndex={-1} className="route-anchor" data-assistant-part="dots">
          <Instrument
            title="Each request"
            note="time against duration · every failed and slow one, a sample of the rest"
            help={
              <>
                Each dot is one request of {routeKey(name)}, by when it started and how long it took, from its traces:
                every failed one, every one at least as slow as the 95th percentile, and an even sample of the rest. A
                dot opens its trace. Drag a box to list the requests in it below; the range stays as it is.
              </>
            }
            tools={pick && <PickChip label={boxWords(pick)} onClear={clear} onUseAsRange={asRange} />}
          >
            {points.data ? (
              <DotChart
                title="Each request"
                summary={pointsSummary(points.data.read)}
                dots={points.data.read.points.map((point) => ({
                  id: point.spanId,
                  at: point.start,
                  value: point.durationMs,
                  tone: point.failed
                    ? "failed"
                    : points.data && points.data.read.p95Ms !== null && point.durationMs >= points.data.read.p95Ms
                      ? "slow"
                      : "ok",
                }))}
                from={points.data.window.from}
                to={points.data.window.to}
                line={points.data.read.p95Ms === null ? null : { value: points.data.read.p95Ms, label: "p95" }}
                dot={(dot) => {
                  const point = pointsById.get(dot.id);

                  return point ? traceLead(point.traceId, point.spanId, point.start) : null;
                }}
                pick={pick}
                onPick={setPick}
                tallest={420}
              />
            ) : points.error ? (
              <p className="metrics-error">The requests could not be read: {points.error}</p>
            ) : (
              <BusyBox variant="inline" message="Reading the requests…" />
            )}
          </Instrument>
        </div>
        <div id="time" ref={timeCard} tabIndex={-1} className="route-anchor" data-assistant-part="time">
          <Instrument
            title="Where the time goes"
            note="a request's average, now · the tick is usual"
            help={
              <>
                Where an average request of {routeKey(name)} spends its time, from its newest traces: each service,
                host, and statement it calls, its own code between calls, and the rest. The tick is the period of equal
                length before. N+1 marks a statement one request ran ten times or more. A service opens its route or its
                page, a host its page or the requests that called it, a statement the requests that ran it, its own code
                the slowest requests, and Everything else the parts it adds up.
              </>
            }
          >
            {time === null ? (
              <BusyBox variant="inline" message="Reading where the time goes…" />
            ) : time.parts.length === 0 ? (
              <p className="metrics-empty">No traced request of this route in the range.</p>
            ) : (
              <RankedBars
                title="Where the time goes"
                items={timeItems(time, service)}
                format={formatMs}
                bar={(item) =>
                  partLead(time.parts.find((part) => partKey(part) === item.key) ?? null, {
                    service,
                    name,
                    params,
                    watched,
                    ownRequests,
                    showEveryPart,
                  })
                }
              />
            )}
          </Instrument>
        </div>
      </InstrumentPair>
      <div id="requests" ref={requestsCard} tabIndex={-1} className="route-anchor" data-assistant-part="requests">
        <Instrument
          title={order === "failed" ? "Failed requests" : order === "newest" ? "Newest requests" : "Slowest requests"}
          note={`${pick ? "in the box on the dots" : rangeWords(range, "of")} · sorted on the server`}
          help={
            <>
              The requests of {routeKey(name)} the server read, the slowest, the failed, or the newest first, at most{" "}
              {listedRequests}: when each started, how long it took, how it ended, its instance, its spans, and what it
              waited on longest. A box drawn on the dots lists only the requests in it. A row opens its trace.
            </>
          }
          tools={
            <span className="route-orders" role="group" aria-label="Which requests">
              {requestOrders.map((one) => (
                <button
                  key={one.id}
                  type="button"
                  aria-pressed={order === one.id}
                  onClick={() =>
                    setParams(
                      (current) => {
                        const next = new URLSearchParams(current);

                        if (one.id === "slowest") {
                          next.delete("requests");
                        } else {
                          next.set("requests", one.id);
                        }

                        return next;
                      },
                      { replace: true },
                    )
                  }
                >
                  {one.label}
                </button>
              ))}
            </span>
          }
        >
          {requests.data ? (
            <DataTable
              label="Requests"
              columns={requestColumns}
              rows={requests.data.requests}
              rowKey={(request) => request.spanId}
              row={(request) => traceLead(request.traceId, request.spanId, request.start)}
              sort={null}
              empty={<p className="metrics-empty">No request of this route matches.</p>}
            />
          ) : requests.error ? (
            <p className="metrics-error">The requests could not be read: {requests.error}</p>
          ) : (
            <BusyBox variant="inline" message="Reading the requests…" />
          )}
          <p className="route-all-traces">
            <Link to={allTraces}>All its traces →</Link>
          </p>
        </Instrument>
      </div>
    </>
  );
}

/** The order the address names, slowest when it names none. */
function readOrder(value: string | null): RequestOrder {
  return value === "failed" || value === "newest" ? value : "slowest";
}

/** The dots in a sentence, for screen readers. */
function pointsSummary(read: RequestPoints): string {
  return (
    `${formatNumber(read.read)} requests read: ${formatNumber(read.failed)} failed, ${formatNumber(read.slow)} slow; ` +
    `${formatNumber(read.points.length)} drawn.`
  );
}

/** A box on the dots in words, for its chip. */
function boxWords(pick: BandPick): string {
  const window = `${clockOf(pick.from)}–${clockOf(pick.to)}`;
  const band =
    pick.high >= noUpperBoundMs
      ? pick.low > 0
        ? `over ${formatMs(pick.low)}`
        : null
      : pick.low > 0
        ? `${formatMs(pick.low)}–${formatMs(pick.high)}`
        : `under ${formatMs(pick.high)}`;

  return band ? `${window} · ${band}` : window;
}

/** A part's key on the bars. */
function partKey(part: TimePart): string {
  return `${part.kind}|${part.service ?? ""}|${part.target}`;
}

/** The parts of a request's time as ranked bars, in the server's order; the part that grew most is amber. */
function timeItems(time: RouteTime, service: string): RankedItem[] {
  const grown = grownPart(time)?.part ?? null;

  return time.parts.map((part) => ({
    key: partKey(part),
    label: partName(part, service),
    detail: partDetail(part),
    badge: part.nPlusOne ? "N+1" : undefined,
    value: part.msPerRequest,
    usual: part.usualMsPerRequest,
    tone: part === grown ? "warning" : "accent",
  }));
}

/** What {@link partLead} needs besides the part. */
interface PartContext {
  /** The service. */
  service: string;
  /** The route. */
  name: RouteName;
  /** The address now. */
  params: URLSearchParams;
  /** The hosts Veyra watches. */
  watched: ReadonlySet<string>;
  /** The slowest requests below, as an address on this page. */
  ownRequests: string;
  /** Lists every part, with nothing folded into Everything else. */
  showEveryPart: () => void;
}

/**
 * Where a part of the time leads (ADR 0058, "Drilling in"): a service to its route's page, or its page; a host to its
 * page when Veyra watches it, else to the route's requests that called it; a statement to the route's requests that ran
 * it, unless the person's teams hide its text; the route's own code to its slowest requests below; and Everything else
 * to the parts it adds up.
 */
function partLead(part: TimePart | null, context: PartContext): Lead | null {
  if (!part) {
    return null;
  }

  const { service, name, params } = context;

  switch (part.kind) {
    case "service": {
      if (!part.service) {
        return null;
      }

      const called = readRouteKey(part.target);

      if (called.method && called.route.startsWith("/")) {
        return {
          href: keepView(routePagePath(part.service, called), params),
          says: `Click to open ${part.service}'s ${part.target}`,
        };
      }

      return {
        href: keepView(`/services/${encodeURIComponent(part.service)}`, params),
        says: `Click to open ${part.service}`,
      };
    }
    case "database":
      return statementLead(service, name, part.target, part.summarized, params);
    case "host":
      return hostLead(service, name, part.target, context.watched.has(part.target), params);
    case "own":
      return { href: context.ownRequests, says: "Click to see the slowest requests" };
    case "others":
      return { onOpen: context.showEveryPart, says: "Click to list the parts it adds up" };
    default:
      return null;
  }
}

/** A request's start as a clock with seconds. */
function clockWithSeconds(instant: string): string {
  const parts = zoneParts(instant);
  const two = (value: number) => String(value).padStart(2, "0");

  return `${two(parts.hour)}:${two(parts.minute)}:${two(parts.second)}`;
}

/** The columns of the requests table; the server orders the rows, so no heading sorts. */
const requestColumns: TableColumn<RouteRequest>[] = [
  {
    key: "start",
    title: "Start",
    main: true,
    cell: (request) => <span className="mono">{clockWithSeconds(request.start)}</span>,
  },
  {
    key: "duration",
    title: "Duration",
    align: "end",
    cell: (request) => formatMs(request.durationMs),
  },
  {
    key: "status",
    title: "Status",
    cell: (request) => (
      <span className={request.failed ? "route-bad" : "route-good"}>
        {request.failed ? "Failed" : "OK"}
        {request.statusCode !== null && <small> {request.statusCode}</small>}
      </span>
    ),
  },
  { key: "instance", title: "Instance", priority: 2, cell: (request) => request.instance ?? "—" },
  {
    key: "spans",
    title: "Spans",
    align: "end",
    priority: 3,
    cell: (request) => (request.spans === null ? "—" : formatNumber(request.spans)),
  },
  {
    key: "waiting",
    title: "Waiting on",
    priority: 2,
    cell: (request) =>
      request.waitingOn
        ? `${request.waitingOn.service ?? request.waitingOn.target} ${formatMs(request.waitingOn.ms)}`
        : "—",
  },
];
