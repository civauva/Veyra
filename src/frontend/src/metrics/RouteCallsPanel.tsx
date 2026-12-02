import { Link } from "react-router";

import type { NPlusOneFinding, RouteCall, RouteCalls, RouteCallsRoute } from "../api/types";
import { formatCount } from "../logs/format";
import { formatClockTime } from "./metricFormat";
import { formatDuration } from "../traces/traceMath";
import { PanelName } from "./TileName";
import { SensitiveText } from "../ui/HiddenValue";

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
  /** The window, for the links to the traces. */
  window: { from: string; to: string };
}

/**
 * Where a service's requests spend their time (VEY-99): route by route, the database statements and outgoing hosts of
 * its newest traces in the window, with calls per request, the 95th percentile of a call, and their time together. A
 * statement one request runs ten or more times is marked N+1. Each route opens its traces.
 *
 * @param props - The service, its calls, and the window.
 * @returns The panel, for the Advanced view.
 */
export function RouteCallsPanel({ service, calls, error, window }: RouteCallsPanelProps) {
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
        <p className="metrics-empty">Reading the traces…</p>
      ) : calls.routes.length === 0 ? (
        <p className="metrics-empty" data-panel-empty>
          No traced request called a database or another host in this range. A service shows its calls here once its SDK
          sends traces with database and HTTP client spans.
        </p>
      ) : (
        <div className="route-calls">
          {calls.routes.slice(0, shownRoutes).map((route) => (
            <RouteBlock key={`${route.method ?? ""} ${route.route}`} service={service} route={route} window={window} />
          ))}
        </div>
      )}
    </section>
  );
}

/** One route: its name, which opens its traces, then its statements and its hosts. */
function RouteBlock({
  service,
  route,
  window,
}: {
  service: string;
  route: RouteCallsRoute;
  window: { from: string; to: string };
}) {
  const traces = new URLSearchParams({ service, from: window.from, to: window.to });

  if (route.route !== "(none)") {
    traces.append("attribute", `http.route:${route.route}`);
  }

  return (
    <article className="route-calls-route" aria-label={`${route.method ?? ""} ${route.route}`.trim()}>
      <h4>
        <Link to={`/traces?${traces.toString()}`}>
          <code>
            {route.method ? `${route.method} ` : ""}
            {route.route}
          </code>
        </Link>
        <small>
          {formatCount(route.requests)} {route.requests === 1 ? "request" : "requests"} ·{" "}
          {formatDuration(route.totalMs)} in calls
        </small>
        {route.nPlusOne && <span className="route-calls-n1">N+1</span>}
      </h4>
      {route.statements.length > 0 && (
        <CallTable caption="Database statements" calls={route.statements} more={route.statementCount} />
      )}
      {route.hosts.length > 0 && <CallTable caption="Other hosts" calls={route.hosts} more={route.hostCount} />}
    </article>
  );
}

/** A route's statements or hosts, the longest together first. */
function CallTable({ caption, calls, more }: { caption: string; calls: RouteCall[]; more: number }) {
  return (
    <table className="route-table route-calls-table">
      <caption>
        {caption}
        {more > calls.length ? `, the ${calls.length} longest of ${more}` : ""}
      </caption>
      <thead>
        <tr>
          <th scope="col">{caption === "Other hosts" ? "Host" : "Statement"}</th>
          <th scope="col" className="number">
            Per request
          </th>
          <th scope="col" className="number">
            p95
          </th>
          <th scope="col" className="number">
            Together
          </th>
        </tr>
      </thead>
      <tbody>
        {calls.map((call, index) => (
          // A hidden statement reads the same as the next hidden one (ADR 0047), so its place keeps the key apart.
          <tr key={`${index} ${call.target}`}>
            <th scope="row">
              <SensitiveText value={call.target}>
                <code>{call.target}</code>
              </SensitiveText>
              {call.nPlusOne && (
                <span className="route-calls-n1" title={`One request ran it ${call.mostPerRequest} times`}>
                  N+1
                </span>
              )}
            </th>
            <td data-label="Per request" className="number">
              {call.callsPerRequest.toFixed(call.callsPerRequest < 10 ? 1 : 0)}
            </td>
            <td data-label="p95" className="number">
              {formatDuration(call.p95Ms)}
            </td>
            <td data-label="Together" className="number">
              {formatDuration(call.totalMs)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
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
