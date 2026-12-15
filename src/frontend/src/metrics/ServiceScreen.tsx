import { useMemo, useRef } from "react";
import { useSearchParams } from "react-router";

import { useShell } from "../app/shellContext";
import { OwnPageOnly, PageRoot, usePageParams } from "../ui/embedded";

import { api } from "../api/client";
import type { ChartLine, MetricRange, ServiceMetrics } from "../api/types";
import { ScreenBar } from "../ui/ScreenBar";
import { useViewMode } from "../ui/ViewToggle";
import { HiddenPanels, PanelsToggle, useEmptyPanels } from "../session/EmptyPanels";
import { exploreWith } from "../explore/exploreAddress";
import { defaultFilters, filtersToUrl } from "../logs/logFilters";
import { carryTime } from "../time/carryTime";
import { BlockPage } from "./BlockPage";
import { LineChart } from "./LineChart";
import { TimeChart, type LeadOf, type TimeMoment, type TimeSeries } from "../ui/instruments";
import { formatAgo, formatAmount, formatRate, formatSeconds, formatShare } from "./metricFormat";
import { parentCrumbs, rangeOf, rangeWords, withRange } from "./metricRange";
import { RangePicker } from "./RangePicker";
import { ServiceLogs } from "./ServiceLogs";
import { isBrowserApp, useWebVitals, WebVitalsPanel } from "./WebVitalsPanel";
import { PanelName } from "./TileName";
import { FigureTile } from "./database/FigureTile";
import { useMetricData } from "./useMetricData";
import { NPlusOneNote, RouteCallsPanel } from "./RouteCallsPanel";
import { NPlusOneFindingsPanel } from "./NPlusOneFindingsPanel";
import { useRouteCalls, type RouteCallsState } from "../traces/useRouteCalls";
import { DependenciesPanel } from "../topology/DependenciesPanel";
import { useNPlusOneFindings, type NPlusOneFindingsState } from "../traces/useNPlusOneFindings";
import "./metrics.css";
import { IgnoredHere } from "../alerts/IgnoredHere";
import { WatchingChecks } from "../uptime/WatchingChecks";
import { keepView, openArea } from "../things/ThingParts";
import { ThingAdvice } from "../advice/ThingAdvice";
import type { HeroAction, HeroFact } from "../things/ThingHero";
import { termText } from "../logs/queryText";
import { routesPick } from "./routeAddress";
import { RoutesInstruments, ShortRoutes } from "./RoutesArea";
import { serviceAreasOf, ServiceHead, useServiceThing } from "./ServiceHead";
import { ServiceClicks } from "./ServiceClicks";
import { serviceClicksAssistant } from "./ServiceClicks.assistant";
import "./routes.css";
import { useAssistantPage } from "../assistant";
import { serviceAssistant } from "./ServiceScreen.assistant";

/**
 * A service's page (ADR 0058): its row, with its name, state, the line saying what needs the person, and its pin;
 * the strip of its areas; and the open area under it, over the chosen range.
 *
 * - **Now**: how it is. Simple shows requests, p95 latency, server errors, and its slowest routes; a browser app shows
 *   its Web Vitals (ADR 0042) in place of those three figures, so Simple keeps to four (VEY-242). Advanced shows both,
 *   and adds request durations by percentile and requests by status class (VEY-37). A figure opens the area it sums
 *   up; a moment of a chart opens the routes in it.
 * - **Routes**: the busiest routes, each opening its own page; Advanced adds every request's time as a heat map and
 *   every route in a table the server sorts (sketch a1), what each request called from its traces (VEY-99), and its
 *   N+1 findings (ADR 0039).
 * - **Clicks**, a browser app's only: each action's time from the click to the screen, split by layer at p50 and p95,
 *   and the catch list that traces the next clicks (ADR 0086).
 * - **Runtime**, Advanced: CPU, memory, and the runtime, where the SDK sends them.
 * - **Dependencies**, Advanced: who calls it, what it calls, and what breaks if it fails (VEY-125).
 * - **Logs**, Advanced: its logs in the range.
 * - **Checks**: the uptime checks that watch it (VEY-150).
 */
export function ServiceScreen() {
  const { trailParents } = useShell();
  // Inside an incident (ADR 0058), the incident names the service's environment.
  const { service = "", area: asked, environment: given } = usePageParams();
  // Clicks opens from its address before the vitals say the service is a browser app (ADR 0086).
  const area = openArea(serviceAreasOf(true), asked);
  const [params, setParams] = useSearchParams();
  const range = rangeOf(params);
  const environment = given ?? params.get("environment");
  const [mode] = useViewMode();
  // Simple is sent its short list of routes; the server keeps it, so the page never hides rows (ADR 0058).
  const simple = mode !== "advanced";
  const { data, notFound, error } = useMetricData(
    `service-${service}-${environment ?? ""}-${range}-${simple ? "simple" : "advanced"}`,
    (signal) => api.serviceMetrics(service, environment, range, signal, simple),
  );
  // Panels with nothing in the range are hidden unless the person shows them all (ADR 0054).
  const { panels } = useEmptyPanels();
  const page = useRef<HTMLElement>(null);
  // A service that sends no request metrics is read over the range itself, so its traces still say where its requests
  // spend their time (ADR 0058).
  const traced: MetricRange | null = data ? `${data.from}~${data.to}` : notFound ? range : null;
  // From the service's traces, over the window its metrics answered (VEY-99).
  const calls = useRouteCalls(service, environment, traced);
  // What the reads every five minutes kept, since when and whether it is gone (ADR 0039).
  const findings = useNPlusOneFindings(service, environment, traced);
  // How a browser app's pages feel to its visitors (ADR 0042). In Simple they take the place of the request figures on
  // Now, so Simple keeps to four figures (VEY-242); on every area they say whether the strip offers Clicks (ADR 0086).
  const vitals = useWebVitals(service, environment, range);
  const browserApp = isBrowserApp(vitals);
  const thing = useServiceThing(service, environment);
  const { alerts, base } = thing;
  const explained = useMemo(() => (data ? { service, metrics: data, alerts } : null), [service, data, alerts]);
  const clicksExplained = useMemo(() => ({ service }), [service]);

  // The Assistant explains Now (ADR 0070); the other areas get their entries later. A service that sends no request
  // metrics has none of the figures the entry reads, so the panel says it is not explained rather than wait.
  useAssistantPage(area.id === "now" && !notFound ? serviceAssistant : null, explained, thing.id);
  // The Clicks area has its own entry (ADR 0086).
  useAssistantPage(area.id === "clicks" ? serviceClicksAssistant : null, clicksExplained, thing.id);

  return (
    <PageRoot ref={page} className="metrics" data-view={mode} data-panels={panels}>
      <ScreenBar
        trail={[
          ...parentCrumbs(trailParents?.service, range, "Services", "metrics-services"),
          // The open area ends the trail, and the service's name leads back to its Now.
          ...(area.id === "now"
            ? [{ label: service }]
            : [{ label: service, to: keepView(base, params) }, { label: area.label }]),
        ]}
        view
      >
        <RangePicker value={range} onChange={(next) => setParams(withRange(params, next), { replace: true })} />
        <PanelsToggle />
      </ScreenBar>
      <BlockPage
        kind="service"
        name={service}
        alerts={alerts}
        area={area.id}
        areaLabel={area.label}
        head={
          <OwnPageOnly>
            <ServiceHead
              service={service}
              thing={thing}
              open={area.id}
              marked={area.id === "now" || area.id === "clicks"}
              browserApp={browserApp}
              facts={data ? serviceFacts(data) : []}
              actions={serviceActions(service, params)}
            />
          </OwnPageOnly>
        }
      >
        {area.id === "now" && mode === "advanced" && <IgnoredHere kind="service" name={service} />}
        {/* A browser app measures how its pages feel to visitors (ADR 0042); a server sends none of these. */}
        {area.id === "now" && <WebVitalsPanel vitals={vitals} advanced={mode === "advanced"} />}

        {error && (
          <p className="metrics-error" role="alert">
            {data ? `Could not refresh: ${error}.` : `The service could not be loaded: ${error}`}
          </p>
        )}
        {/* A service that sends only logs is told from them, rather than shown empty (VEY-112). */}
        {((area.id === "now" && notFound) || area.id === "logs") && (
          <ServiceLogs
            service={service}
            environment={environment}
            range={range}
            figures={area.id === "logs" || !browserApp}
          />
        )}
        {area.id === "now" &&
          data &&
          (mode === "advanced" ? (
            <ServicePanels service={data} range={range} calls={calls} findings={findings} part="now" advanced />
          ) : (
            <>
              <NPlusOneNote calls={calls.data} findings={findings.data?.findings} />
              <ServiceBasics service={data} figures={!browserApp} />
            </>
          ))}
        {(area.id === "routes" || area.id === "runtime") && data && (
          <ServicePanels
            service={data}
            range={range}
            calls={calls}
            findings={findings}
            part={area.id === "routes" ? "routes" : "runtime"}
            advanced={!simple}
            environment={environment}
          />
        )}
        {area.id === "routes" && !data && notFound && (
          <TracedRoutes service={service} calls={calls} findings={findings} advanced={!simple} />
        )}
        {/* A browser app's clicks: where each action's time goes, and the catch list (ADR 0086). */}
        {area.id === "clicks" && <ServiceClicks service={service} environment={environment} range={range} />}
        {area.id === "dependencies" && (
          <DependenciesPanel id={`service:${environment ?? ""}:${service}`} name={service} environment={environment} />
        )}
        {/* What could be better on the service, from the Advice list (ADR 0067). */}
        {area.id === "advice" && <ThingAdvice thing={thing.id} name={service} />}
        {/* The uptime checks that test the service from outside, as its visitors reach it (VEY-150). */}
        {area.id === "checks" && (
          <WatchingChecks watches={{ kind: "service", name: service }} environment={environment} />
        )}
      </BlockPage>
      <HiddenPanels root={page} />
    </PageRoot>
  );
}

/** Props for {@link TracedRoutes}. */
interface TracedRoutesProps {
  /** The service. */
  service: string;
  /** What its traced requests called, route by route. */
  calls: RouteCallsState;
  /** Its stored N+1 findings. */
  findings: NPlusOneFindingsState;
  /** Whether the Advanced view shows them. */
  advanced: boolean;
}

/**
 * The Routes area of a service that sends traces but no request metrics: a sentence says so, Simple says whether its
 * requests repeat queries, and Advanced lists, route by route, what its traced requests called, with the N+1 findings.
 */
function TracedRoutes({ service, calls, findings, advanced }: TracedRoutesProps) {
  return (
    <>
      <p className="metrics-empty">
        {service} sends no request metrics, so its routes come from its traces: what each route&apos;s requests called
        and how long it took.{advanced ? "" : " Advanced lists them."}
      </p>
      {advanced ? (
        <div className="routes-area">
          <RouteCallsPanel service={service} calls={calls.data} error={calls.error} />
          <NPlusOneFindingsPanel service={service} findings={findings.data} error={findings.error} />
        </div>
      ) : (
        <NPlusOneNote calls={calls.data} findings={findings.data?.findings} />
      )}
    </>
  );
}

/**
 * The service's facts for its header (VEY-192): its runtime, environment, instances, and last point; the instances'
 * names are for Advanced.
 */
function serviceFacts(service: ServiceMetrics): HeroFact[] {
  const { card, instanceNames } = service;
  const count = instanceNames.length;

  return [
    { icon: "code", text: card.runtime },
    { icon: "globe", text: card.environment },
    { icon: "layers", text: count === 0 ? null : `${count} ${count === 1 ? "instance" : "instances"}` },
    { icon: "clock", text: `Last point ${formatAgo(card.lastSeen, new Date())}` },
    { icon: "server", text: count === 0 ? null : instanceNames.join(", "), advanced: true },
  ];
}

/**
 * The service's actions after the pin: its logs and its traces over the range the page shows, in Explore (ADR 0058).
 */
function serviceActions(service: string, params: URLSearchParams): HeroAction[] {
  return [
    {
      label: "Open logs",
      icon: "logs",
      to: carryTime(exploreWith("logs", filtersToUrl({ ...defaultFilters, services: [service] })), params),
    },
    {
      label: "Open traces",
      icon: "traces",
      to: carryTime(exploreWith("traces", { q: termText("service", service) }), params),
    },
  ];
}

/**
 * A line added up point by point from a read's lines, such as every request whatever its status.
 *
 * @param lines - The lines, on the same steps.
 * @param label - The new line's name.
 * @returns The sum; a step is null where every line is.
 */
function sumOf(lines: ChartLine[], label: string): ChartLine {
  const first = lines[0];
  const points = (first?.points ?? []).map((point, index) => {
    const values = lines.map((line) => line.points[index]?.value ?? null).filter((value) => value !== null);

    return { at: point.at, value: values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) };
  });

  return { label, latest: [...points].reverse().find((point) => point.value !== null)?.value ?? null, points };
}

/**
 * The share of 5xx answers point by point, from the requests by status class.
 *
 * @param requests - The requests per second by status class.
 * @returns The share, from 0 to 1; a step is null without requests.
 */
function errorShareOf(requests: ChartLine[]): ChartLine {
  const all = sumOf(requests, "all");
  const errors = requests.find((line) => line.label === "5xx");
  const points = all.points.map((point, index) => {
    const failed = errors?.points[index]?.value ?? 0;

    return { at: point.at, value: point.value ? failed / point.value : null };
  });

  return {
    label: "5xx share",
    latest: [...points].reverse().find((point) => point.value !== null)?.value ?? null,
    points,
  };
}

/** A line with nothing on it, for a figure whose line the read did not send. */
const noLine: ChartLine = { label: "", latest: null, points: [] };

/** Props for {@link ServiceFigures}. */
interface ServiceFiguresProps {
  /** The service's metrics. */
  service: ServiceMetrics;
  /** Whether the Advanced view shows them: then p50 beside p95, the 5xx figure sorted by errors, CPU and memory. */
  advanced: boolean;
}

/**
 * The service's key figures as the database page draws its own (VEY-201): a card each with its value, its line over the
 * range, a red or amber frame when in trouble, and the whole card a link to the area it sums up (ADR 0058).
 */
function ServiceFigures({ service, advanced }: ServiceFiguresProps) {
  const [params] = useSearchParams();
  const { card } = service;
  const base = `/services/${encodeURIComponent(card.name)}`;
  const routes = keepView(`${base}/routes`, params);
  const runtime = keepView(`${base}/runtime`, params);
  const sorted = (sort: string) => `${routes}${routes.includes("?") ? "&" : "?"}sort=${sort}`;
  const find = (lines: ChartLine[], label: string) => lines.find((line) => line.label === label);
  const errorRatio = card.serverErrorRatio;
  const share = (value: number) => formatShare(value);

  return (
    <>
      <section className="database-tiles" aria-label="Key figures" data-assistant-part="figures">
        <FigureTile
          assistant="requests"
          label="Requests"
          help="HTTP requests the service answered per second over the last 5 minutes, over every instance, from the SDK's http.server.request.duration. The line covers the range."
          value={formatRate(card.requestsPerSecond)}
          unit="per second"
          line={sumOf(service.requests, "requests per second")}
          lead={{ href: sorted("requests.desc"), says: "See the busiest routes" }}
        />
        <FigureTile
          assistant="latency"
          label="Latency p95"
          help="95 of every 100 requests over the last 5 minutes took this long or less, so it shows how the slow end of normal feels. The line covers the range."
          value={formatSeconds(card.p95Seconds)}
          note={advanced ? `p50 ${formatSeconds(find(service.latency, "p50")?.latest ?? null)}` : undefined}
          line={find(service.latency, "p95") ?? noLine}
          format={formatSeconds}
          lead={{ href: routes, says: "See the slowest routes" }}
        />
        <FigureTile
          assistant="errors"
          label="5xx answers"
          help="The share of requests over the last 5 minutes answered with a 5xx status, an error on the server. It turns red from 1%. The line covers the range."
          value={formatShare(errorRatio)}
          line={errorShareOf(service.requests)}
          format={share}
          bad={errorRatio !== null && errorRatio >= 0.01}
          lead={{ href: advanced ? sorted("errors.desc") : routes, says: "See the routes" }}
        />
        {advanced && (
          <>
            <FigureTile
              assistant="cpu"
              label="CPU"
              help="CPU the service's processes use over the last 5 minutes, of the CPUs they may use, from the SDK's process or runtime metrics."
              value={formatShare(card.cpuRatio)}
              line={find(service.resources, "cpu") ?? noLine}
              format={share}
              lead={{ href: runtime, says: "See the runtime" }}
            />
            <FigureTile
              assistant="memory"
              label="Memory"
              help="Memory the service's processes use now, added up over its instances, from the SDK's process or runtime metrics. Memory that only grows can be a leak."
              value={formatAmount(card.memoryBytes)}
              line={find(service.resources, "memory") ?? noLine}
              format={formatAmount}
              lead={{ href: runtime, says: "See the runtime" }}
            />
          </>
        )}
      </section>
    </>
  );
}

/** Props for {@link ServiceBasics}. */
interface ServiceBasicsProps {
  /** The service's metrics. */
  service: ServiceMetrics;
  /** False for a browser app, whose Web Vitals are its figures in Simple; its request figures stay in Advanced. */
  figures: boolean;
}

/** The Simple view: three figures, or a browser app's Web Vitals above it, and the five slowest routes. */
function ServiceBasics({ service, figures }: ServiceBasicsProps) {
  const { card } = service;
  // The server picks them from every route, not only the busiest it lists (VEY-68).
  const slowest = service.slowestRoutes;

  return (
    <>
      {figures && <ServiceFigures service={service} advanced={false} />}
      <div className="metric-panels">
        <section data-panel className="metric-panel wide" aria-labelledby="service-slowest">
          <div className="metric-panel-head">
            <PanelName id="service-slowest" name="Slowest routes">
              Of the ten busiest routes over the last 5 minutes, the five whose 95th percentile of duration was highest,
              with their requests per second and share of 5xx answers. Start with these when the service feels slow. A
              route opens its own page.
            </PanelName>
            <span>p95, last 5 minutes</span>
          </div>
          {slowest.length === 0 ? (
            <p className="metrics-empty" data-panel-empty>
              No requests in the last 5 minutes.
            </p>
          ) : (
            <ShortRoutes service={card.name} routes={slowest} label="Slowest routes" />
          )}
        </section>
        <p className="metric-more">
          {figures ? "p50 and p99" : "Requests, latency, and 5xx answers as figures"}, requests by status class, every
          route, CPU and memory, and the runtime are in the Advanced view.
        </p>
      </div>
    </>
  );
}

/** Props for {@link ServicePanels}. */
interface ServicePanelsProps {
  /** The service's metrics. */
  service: ServiceMetrics;
  /** The range the screen shows, for the panels' words. */
  range: MetricRange;
  /** What its requests called, route by route, from its traces (VEY-99). */
  calls: RouteCallsState;
  /** Its stored N+1 findings (ADR 0039). */
  findings: NPlusOneFindingsState;
  /** Which area's panels: Now's figures and charts, the routes, or CPU, memory, and the runtime. */
  part: "now" | "routes" | "runtime";
  /**
   * Whether the Advanced view shows them. Simple's routes are the short list and a sentence on N+1 queries; the
   * instruments, the calls route by route, and the findings are Advanced (ADR 0058).
   */
  advanced: boolean;
  /** The environment, for the Routes area's reads; null for every one. */
  environment?: string | null;
}

/** The series of a metric read's lines that the chart draws, in the order given. */
function seriesOf(lines: ChartLine[], picks: [string, string, string?, Partial<TimeSeries>?][]): TimeSeries[] {
  return picks.flatMap(([label, color, name, more]) => {
    const line = lines.find((one) => one.label === label);

    return line ? [{ name: name ?? label, color, points: line.points, latest: line.latest, ...more }] : [];
  });
}

/** The panels of one of the service's areas. */
function ServicePanels({ service, range, calls, findings, part, advanced, environment = null }: ServicePanelsProps) {
  const [params] = useSearchParams();
  const { card } = service;
  const find = (lines: ChartLine[], label: string) => lines.find((line) => line.label === label);
  const pick = (lines: ChartLine[], picks: [string, string, string?][]) =>
    picks.flatMap(([label, color, name]) => {
      const line = find(lines, label);

      return line ? [{ line, color, name: name ?? label }] : [];
    });
  const hasRuntime = service.runtime.some((line) => line.latest !== null);
  const hasResources = service.resources.some((line) => line.latest !== null);
  const base = `/services/${encodeURIComponent(card.name)}`;
  const routes = keepView(`${base}/routes`, params);
  // A moment of the Now charts opens the routes in it: the Routes area with the moment as its pick (ADR 0058).
  const moment: LeadOf<TimeMoment> = (one) => ({
    href: `${routes}${routes.includes("?") ? "&" : "?"}pick=${encodeURIComponent(
      routesPick.write({ from: one.at, to: one.until, rows: [] }),
    )}`,
    says: "Click to list the routes in this step",
  });

  return (
    <>
      {part === "now" && <ServiceFigures service={service} advanced />}

      <div className="metric-panels">
        {part === "now" && (
          <section data-panel className="metric-panel" aria-labelledby="service-latency" data-assistant-part="charts">
            <div className="metric-panel-head">
              <PanelName id="service-latency" name="Latency">
                How long requests took {rangeWords(range, "over")}: p50 is the typical request, p95 and p99 the slow
                ones. A p99 far above p95 means a few requests are much slower than the rest. A moment opens the routes
                that answered in it.
              </PanelName>
              <span>from http.server.request.duration</span>
            </div>
            <TimeChart
              title="Request duration"
              marksPanel
              format={formatSeconds}
              moment={moment}
              series={seriesOf(service.latency, [
                ["p95", "var(--metric-violet)", "p95", { filled: true }],
                ["p50", "var(--accent)"],
                ["p99", "var(--error-fg)", "p99", { dashed: true }],
              ])}
            />
          </section>
        )}

        {part === "now" && (
          <section data-panel className="metric-panel" aria-labelledby="service-requests">
            <div className="metric-panel-head">
              <PanelName id="service-requests" name="Requests" label="the Requests chart">
                Requests per second {rangeWords(range, "over")}, by the class of their status: 2xx and 3xx answered
                well, 4xx were refused, such as a page not found, and 5xx failed on the server. A rise in 5xx needs a
                look. A moment opens the routes that answered in it.
              </PanelName>
              <span>per second</span>
            </div>
            <TimeChart
              title="Requests per second"
              marksPanel
              format={formatRate}
              moment={moment}
              series={seriesOf(service.requests, [
                ["ok", "var(--ok-fg)", "2xx and 3xx", { filled: true }],
                ["4xx", "var(--warning-fg)"],
                ["5xx", "var(--error-fg)"],
              ])}
            />
          </section>
        )}

        {part === "routes" && (
          <section data-panel className="metric-panel wide" aria-labelledby="service-routes">
            <div className="metric-panel-head">
              <PanelName id="service-routes" name="Routes">
                The busiest routes over the last 5 minutes, ten in Advanced and five in Simple, with requests per
                second, the 95th percentile of their duration, and the share answered with a 5xx status, which turns red
                from 1%. A route behind an open alert comes first and says why: 5xx when its share of server errors is
                at the error alert&apos;s threshold or past it, slow when its p95 is at the latency alert&apos;s. A
                route opens its own page.
              </PanelName>
              <span>
                {service.routes.some((route) => route.marks.length > 0)
                  ? "routes behind an alert first, then the busiest, last 5 minutes"
                  : "busiest first, last 5 minutes"}
              </span>
            </div>
            {service.routes.length === 0 ? (
              <p className="metrics-empty" data-panel-empty>
                No requests in the last 5 minutes.
              </p>
            ) : (
              <ShortRoutes service={card.name} routes={service.routes} label="Busiest routes" />
            )}
          </section>
        )}

        {part === "routes" && !advanced && <NPlusOneNote calls={calls.data} findings={findings.data?.findings} />}

        {part === "routes" && advanced && (
          <div className="routes-area">
            <p className="route-advanced">
              <span>Advanced</span> Simple ends above. Everything below is the same data, deeper.
            </p>
            <RoutesInstruments service={card.name} environment={environment} range={range} />
            <RouteCallsPanel service={service.card.name} calls={calls.data} error={calls.error} />
            <NPlusOneFindingsPanel service={service.card.name} findings={findings.data} error={findings.error} />
          </div>
        )}

        {part === "runtime" && !hasResources && !hasRuntime && (
          <p className="metrics-empty">
            {service.card.name} sends no CPU, memory, or runtime metrics. The SDK&apos;s process and runtime
            instrumentation sends them.
          </p>
        )}

        {part === "runtime" && hasResources && (
          <section data-panel className="metric-panel" aria-labelledby="service-resources">
            <div className="metric-panel-head">
              <PanelName id="service-resources" name="CPU and memory">
                CPU the service&apos;s processes use, of the CPUs they may use, and their memory, added up over its
                instances, {rangeWords(range, "over")}. From the SDK&apos;s process or runtime metrics.
              </PanelName>
            </div>
            <LineChart
              title="CPU in use"
              max={1}
              format={formatShare}
              series={pick(service.resources, [["cpu", "var(--accent)", "CPU"]])}
            />
            <LineChart
              title="Memory"
              height={120}
              format={(value) => formatAmount(value)}
              series={pick(service.resources, [["memory", "var(--ok-fg)", "memory"]]).map((one) => ({
                ...one,
                filled: true,
              }))}
            />
          </section>
        )}

        {part === "runtime" && hasRuntime && (
          <section data-panel className="metric-panel" aria-labelledby="service-runtime">
            <div className="metric-panel-head">
              <PanelName id="service-runtime" name={card.runtime ?? "Runtime"} label="Runtime">
                The runtime&apos;s own metrics {rangeWords(range, "over")}, where the SDK sends them: garbage
                collections per minute, work waiting in the thread pool queue, and the pool&apos;s threads. A queue that
                keeps growing means the service cannot keep up.
              </PanelName>
            </div>
            <LineChart
              title="Runtime"
              marksPanel
              format={formatRate}
              series={pick(service.runtime, [
                ["gc", "var(--metric-violet)", "collections per minute"],
                ["queue", "var(--warning-fg)", "thread pool queue"],
                ["threads", "var(--metric-teal)", "threads"],
              ])}
            />
          </section>
        )}
      </div>
    </>
  );
}
