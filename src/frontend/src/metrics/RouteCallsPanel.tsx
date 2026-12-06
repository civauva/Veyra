import { Link, useSearchParams } from "react-router";

import type { NPlusOneFinding, RouteCall, RouteCalls, RouteCallsRoute } from "../api/types";
import { formatCount } from "../logs/format";
import { formatClockTime } from "./metricFormat";
import { formatDuration } from "../traces/traceMath";
import { PanelName } from "./TileName";
import { SensitiveText } from "../ui/HiddenValue";
import { BusyBox } from "../ui/BusyBox";
import { DataTable, type Lead, type TableColumn } from "../ui/instruments";
import { keepView } from "../things/ThingParts";
import { routeKey, routePagePath } from "./routeAddress";
import { hostLead, statementLead } from "./callLeads";
import { useWatchedHosts } from "./useWatchedHosts";

/** The routes the panel lists. */
const shownRoutes = 8;

/** Props for {@link RouteCallsPanel} and {@link NPlusOneNote}. */
export interface RouteCallsPanelProps {
  /** The service. */
  service: string;
  /** What its requests called, or null while it is read. */
  calls: RouteCalls | null;
  /** What went wrong reading it, or null. */
  error: string | null;
}

/**
 * Where a service's requests spend their time (VEY-99): route by route, the database statements and outgoing hosts of
 * its newest traces in the window, with calls per request, the 95th percentile of a call, and their time together. A
 * statement one request runs ten or more times is marked N+1. Each route opens its own page, each statement the route's
 * requests that ran it, and each host its page when Veyra watches it, else the route's requests that called it
 * (ADR 0058).
 *
 * @param props - The service and its calls.
 * @returns The panel, for the Advanced view.
 */
export function RouteCallsPanel({ service, calls, error }: RouteCallsPanelProps) {
  const shown = (calls?.routes ?? []).slice(0, shownRoutes);
  const watched = useWatchedHosts(shown.flatMap((route) => route.hosts.map((host) => host.target)));

  return (
    <section data-panel className="metric-panel wide" aria-labelledby="service-calls">
      <div className="metric-panel-head">
        <PanelName id="service-calls" name="Where requests spend their time">
          From the service&apos;s newest traces in the range: for each route, the database statements and other hosts
          its requests called, how often per request, the 95th percentile of one call, and their time together. A
          statement one request ran ten or more times is an N+1, usually a lazy load in a loop. These are the traces
          Veyra received, not every request.
        </PanelName>
        {calls && (
          <span>
            {formatCount(calls.requests)} {calls.requests === 1 ? "request" : "requests"}
            {calls.requests >= calls.maxRequests ? ", the newest" : ""}
          </span>
        )}
      </div>
      {error ? (
        <p className="metrics-empty">Could not read the traces: {error}</p>
      ) : calls === null ? (
        <BusyBox variant="inline" message="Reading the traces…" />
      ) : calls.routes.length === 0 ? (
        <p className="metrics-empty" data-panel-empty>
          No traced request called a database or another host in this range. A service shows its calls here once its SDK
          sends traces with database and HTTP client spans.
        </p>
      ) : (
        <div className="route-calls">
          {shown.map((route) => (
            <RouteBlock
              key={`${route.method ?? ""} ${route.route}`}
              service={service}
              route={route}
              watched={watched}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** One route: its name, which opens its own page, then its statements and its hosts. */
function RouteBlock({
  service,
  route,
  watched,
}: {
  service: string;
  route: RouteCallsRoute;
  watched: ReadonlySet<string>;
}) {
  const [params] = useSearchParams();

  return (
    <article className="route-calls-route" aria-label={routeKey(route)}>
      <h4>
        <Link to={keepView(routePagePath(service, route), params)}>
          <code>{routeKey(route)}</code>
        </Link>
        <small>
          {formatCount(route.requests)} {route.requests === 1 ? "request" : "requests"} ·{" "}
          {formatDuration(route.totalMs)} in calls
        </small>
        {route.nPlusOne && <span className="route-calls-n1">N+1</span>}
      </h4>
      {route.statements.length > 0 && (
        <CallTable
          caption="Database statements"
          calls={route.statements}
          more={route.statementCount}
          lead={(call) => statementLead(service, route, call.target, undefined, params)}
        />
      )}
      {route.hosts.length > 0 && (
        <CallTable
          caption="Other hosts"
          calls={route.hosts}
          more={route.hostCount}
          lead={(call) => hostLead(service, route, call.target, watched.has(call.target), params)}
        />
      )}
    </article>
  );
}

/**
 * A route's statements or hosts, the longest together first, as the server ranked them. Each row leads where its
 * caller says: a statement to the requests that ran it, a host to its page or the requests that called it. A statement
 * the person's teams hide leads nowhere.
 */
function CallTable({
  caption,
  calls,
  more,
  lead,
}: {
  caption: string;
  calls: RouteCall[];
  more: number;
  lead: (call: RouteCall) => Lead | null;
}) {
  const columns: TableColumn<RouteCall>[] = [
    {
      key: "target",
      title: caption === "Other hosts" ? "Host" : "Statement",
      main: true,
      cell: (call) => (
        <>
          <SensitiveText value={call.target}>
            <code>{call.target}</code>
          </SensitiveText>
          {call.nPlusOne && (
            <span className="route-calls-n1" title={`One request ran it ${call.mostPerRequest} times`}>
              N+1
            </span>
          )}
        </>
      ),
    },
    {
      key: "perRequest",
      title: "Per request",
      align: "end",
      cell: (call) => call.callsPerRequest.toFixed(call.callsPerRequest < 10 ? 1 : 0),
    },
    { key: "p95", title: "p95", align: "end", priority: 2, cell: (call) => formatDuration(call.p95Ms) },
    { key: "together", title: "Together", align: "end", cell: (call) => formatDuration(call.totalMs) },
  ];

  return (
    <div className="route-calls-table">
      <h5>
        {caption}
        {more > calls.length ? `, the ${calls.length} longest of ${more}` : ""}
      </h5>
      <DataTable
        label={caption}
        columns={columns}
        rows={calls}
        // A hidden statement reads the same as the next hidden one (ADR 0047), so its place keeps the key apart.
        rowKey={(call) => `${calls.indexOf(call)} ${call.target}`}
        row={lead}
        sort={null}
      />
    </div>
  );
}

/**
 * The N+1s of a service in a few words, for the Simple view (VEY-99): what needs you and how to fix it, and since when
 * it is found when a stored finding says so (ADR 0039). Nothing when there is none.
 *
 * @param props - The service's calls, and its stored findings when they are read.
 * @returns The note, or nothing.
 */
export function NPlusOneNote({
  calls,
  findings = [],
  now = new Date(),
}: Pick<RouteCallsPanelProps, "calls"> & {
  /** The service's stored findings, to say since when the first N+1 is found. */
  findings?: NPlusOneFinding[];
  /** The current time, for today and yesterday. */
  now?: Date;
}) {
  const found = (calls?.routes ?? []).flatMap((route) =>
    route.statements.filter((call) => call.nPlusOne).map((call) => ({ route, call })),
  );

  const [first] = found;

  if (!first) {
    return null;
  }

  const since = findings.find(
    (finding) =>
      finding.goneAt === null &&
      finding.route === first.route.route &&
      finding.method === first.route.method &&
      finding.statement === first.call.target,
  );

  return (
    <p className="route-calls-note" role="status">
      <b>N+1.</b> On <code>{`${first.route.method ?? ""} ${first.route.route}`.trim()}</code>, one request ran{" "}
      <SensitiveText value={first.call.target}>
        <code>{first.call.target}</code>
      </SensitiveText>{" "}
      {first.call.mostPerRequest} times
      {found.length > 1 ? `, and ${found.length - 1} more like it` : ""}.
      {since ? ` Found since ${formatClockTime(since.firstSeen, now)}.` : ""} Load what it reads in one query, before
      the loop. The Advanced view lists them all.
    </p>
  );
}
