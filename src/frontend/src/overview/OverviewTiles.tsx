import type { ReactNode, RefObject } from "react";
import { Link, useSearchParams } from "react-router";

import { IgnoreMenu } from "../alerts/IgnoreMenu";
import { LevelMark } from "../alerts/LevelMark";
import { FigureTag } from "../assistant";
import { levelTone } from "../alerts/alertLevels";
import { alertFixPath } from "../alerts/rulePath";
import {
  containerPath,
  formatMeasure,
  ruleName,
  ruleSentence,
  ruleSummary,
  spokenName,
  subjectLabel,
} from "../alerts/ruleWords";
import type { AgentState, HomeAlert, HostRow, IncidentSummary, Overview, ServiceRow } from "../api/types";
import { formatAge, formatBytes, formatRatio } from "../home/homeFormat";
import { formatSeconds, formatSpan } from "../metrics/metricFormat";
import { changeTone, changeWords, seenWords, shortCount } from "../resources/resourceFormat";
import { HealthPill } from "../resources/ResourceScreen";
import { MiniLine } from "../resources/MiniLine";
import { agentStateWords } from "../settings/monitoringFormat";
import { carryTime } from "../time/carryTime";
import { incidentPath, thingKey } from "../incidents/incidentShape";
import { useIncidentSummaries } from "../incidents/useIncidents";
import { mayReach } from "../session/access";
import { useSession } from "../session/useSession";
import { readThingId, thingAddress } from "../things/thingId";
import { sliceHref } from "../time/sliceHref";
import { explorePath, exploreWith } from "../explore/exploreAddress";
import { HelpTip } from "../ui/HelpTip";
import { TimeChart, type LeadOf, type TimeMoment, type TimeSeries } from "../ui/instruments";
import { alertTarget, needsLines, type NeedsLine } from "./needsLines";
import { OverviewPanel } from "./OverviewPanel";

/*
 * The tiles of the Overview board (ADR 0046). Each scales to its own box, not to the window: a table fits as many rows
 * as its tile holds and leaves out its optional columns in a narrow tile, a chart fills its tile, and the figures wrap.
 */

/** The least height of a chart in a tile one row high, so it fits beside a list; a taller tile stretches it. */
const chartLeast = 140;

/** Props for one figure tile. */
interface FigureProps {
  label: string;
  /** Whether only the Advanced view shows it (VEY-88). */
  advanced?: boolean;
  /** The screen with the details, which the whole tile opens in the same range (VEY-82). */
  to: string;
  value: ReactNode;
  detail: ReactNode;
  help: string;
  tone?: "warn" | "bad";
  line?: (number | null)[];
  /** Its ID in the Overview's Assistant entry (ADR 0070), which tags it while the numbers show. */
  assistant?: string;
}

/**
 * One figure tile: its name with its question mark, the figure, a line under it, and its trend when known. The whole
 * tile opens the screen behind the figure; its name is the link, so a screen reader hears where it leads.
 */
function Figure({ label, to, value, detail, help, tone, line, advanced = false, assistant }: FigureProps) {
  const [params] = useSearchParams();

  return (
    <div
      className={["ov-figure", tone, advanced ? "advanced-only" : ""].filter(Boolean).join(" ")}
      data-figure
      data-assistant-figure={assistant}
    >
      <div className="ov-figure-name">
        {assistant && <FigureTag figure={assistant} />}
        <Link className="ov-figure-link" to={carryTime(to, params)}>
          {label}
        </Link>
        <HelpTip label={label}>{help}</HelpTip>
      </div>
      <div className="ov-figure-value">{value}</div>
      <div className="ov-figure-detail">{detail}</div>
      {line && <MiniLine values={line} tone={tone === "bad" ? "bad" : "ok"} className="ov-figure-line" />}
    </div>
  );
}

/** One state in a {@link Split}: its count, its name, and its colour. */
interface SplitPart {
  /** How many things are in it. */
  count: number;
  /** Its name, such as `warning`. */
  name: string;
  /** Its colour: fine, amber, red, or quiet. */
  tone: "ok" | "warn" | "bad" | "quiet";
}

/**
 * What "4 / 6" leaves you to guess (VEY-201): a bar split by state, and a chip naming each state that is not fine with
 * its count, a zero one faded. The worst thing's name follows; the whole tile already opens it.
 *
 * @param props.parts - The states, the fine one first.
 * @param props.worst - The worst thing's name, or null when nothing is wrong.
 * @returns The bar, the chips, and the worst.
 */
function Split({ parts, worst }: { parts: SplitPart[]; worst: string | null }) {
  const total = parts.reduce((sum, part) => sum + part.count, 0);
  const said = parts
    .filter((part) => part.count > 0)
    .map((part) => `${part.count} ${part.name}`)
    .join(", ");

  return (
    <>
      <span className="ov-split" role="img" aria-label={said || "none"}>
        {total > 0 &&
          parts
            .filter((part) => part.count > 0)
            .map((part) => (
              <i key={part.name} className={part.tone} style={{ flexGrow: part.count }} aria-hidden="true" />
            ))}
      </span>
      <span className="ov-split-chips">
        {parts.slice(1).map((part) => (
          <span key={part.name} className={`ov-split-chip ${part.count > 0 ? part.tone : "zero"}`}>
            <i aria-hidden="true" />
            {part.count} {part.name}
          </span>
        ))}
      </span>
      {worst && <span className="ov-split-worst">Worst: {worst}</span>}
    </>
  );
}

/**
 * The name of a figure's thing, when the figure is red or amber.
 *
 * @param thing - The figure's thing, `kind:environment:name`, or null.
 * @param alarmed - Whether the figure is red or amber.
 * @returns Its name, or null.
 */
function worstName(thing: string | null, alarmed: boolean): string | null {
  return (alarmed && thing ? readThingId(thing)?.name : null) ?? null;
}

/**
 * Availability as a percentage with two decimals near the top, where the difference between 99.95 % and 100 % is the
 * whole point of the figure.
 *
 * @param ratio - The share, from 0 to 1, or null.
 * @returns The words, or a dash.
 */
export function availabilityWords(ratio: number | null): string {
  if (ratio === null) {
    return "—";
  }

  const percent = ratio * 100;

  return `${percent >= 99 && percent < 100 ? (Math.floor(percent * 100) / 100).toFixed(2) : formatRatio(ratio).replace("%", "")}%`;
}

/**
 * A change in a tile's few words, such as "↑ 12% vs before".
 *
 * @param change - The change, as the server works it out, or null.
 * @param points - Whether it is a change of a ratio, in percentage points.
 * @returns The words.
 */
function shortChange(change: number | null, points = false): string {
  return change === null
    ? "nothing to compare"
    : changeWords(change, points).replace(" vs the period before", " vs before");
}

/** A share as a percentage, amber from 70 % and red from 85 %, as the tables of screenshot 5 show it. */
function Percent({ ratio }: { ratio: number | null }) {
  if (ratio === null) {
    return <span className="ov-none">—</span>;
  }

  const percent = Math.round(ratio * 100);

  return <span className={percent >= 85 ? "ov-bad" : percent >= 70 ? "ov-warn" : undefined}>{percent}%</span>;
}

/**
 * Whether the signed-in person may open incidents, which belong to the alerts area (ADR 0047).
 *
 * @returns True when they may.
 */
function useMayOpenIncidents(): boolean {
  const { state } = useSession();

  return state.status === "signedIn" && mayReach(state.session, "alerts");
}

/**
 * Where a figure leads (ADR 0058): when it is red or amber, the thing the server names behind it, never a list; when it
 * is fine, or no thing is named, the list behind it.
 *
 * @param thing - The figure's thing, `kind:environment:name`, or null.
 * @param alarmed - Whether the figure is red or amber.
 * @param list - The list behind the figure.
 * @returns Where the figure leads.
 */
function figurePath(thing: string | null, alarmed: boolean, list: string): string {
  const ref = alarmed && thing ? readThingId(thing) : null;

  return ref ? thingAddress(ref) : list;
}

/** A host's or a container's own page (ADR 0058). */
function hostPath(row: HostRow): string {
  return row.kind === "host"
    ? `/hosts/${encodeURIComponent(row.name)}`
    : containerPath({ kind: "container", name: row.name, part: row.parent });
}

/**
 * The figure strip of screenshot 5: eight figures in Advanced, four in Simple, wrapping to the width of its tile. A red
 * or amber figure opens the worst thing behind it (ADR 0058).
 *
 * @param props.overview - The Overview, while it loads null.
 * @returns The figures.
 */
export function Figures({ overview }: { overview: Overview | null }) {
  if (!overview?.figures) {
    return <section className="ov-figures" aria-label="Figures" aria-busy="true" />;
  }

  const { services, hosts, databases, requests, errorRatio, openAlerts, jobs, availability } = overview.figures;
  const activity = overview.activity?.points ?? [];
  const alertsOpen = openAlerts.critical + openAlerts.warning;
  const servicesTone = services.critical > 0 ? "bad" : services.warning > 0 ? "warn" : undefined;
  const servicesAlarmed = servicesTone !== undefined;
  const hostsSilent = Math.max(0, hosts.known - hosts.online);
  const errorTone = changeTone(errorRatio.change, true) === "bad" ? "bad" : undefined;
  const alertsTone = openAlerts.critical > 0 ? "bad" : openAlerts.warning > 0 ? "warn" : undefined;

  return (
    <section className="ov-figures" aria-label="Figures" data-assistant-part="figures">
      <Figure
        label="Services"
        assistant="services"
        to={figurePath(services.thing, servicesAlarmed, "/services")}
        value={
          <>
            {services.healthy} <small>of {services.total} healthy</small>
          </>
        }
        detail={
          <Split
            parts={[
              { count: services.healthy, name: "healthy", tone: "ok" },
              { count: services.critical, name: "critical", tone: "bad" },
              { count: services.warning, name: "warning", tone: "warn" },
              { count: services.silent, name: "silent", tone: "quiet" },
            ]}
            worst={worstName(services.thing, servicesAlarmed)}
          />
        }
        tone={servicesTone}
        help="Services without an open alert, of every service Veyra knows. The bar splits them by state: critical and warning have an open alert, silent ones sent nothing lately. When one is not healthy, the figure names the worst and opens it."
      />
      <Figure
        label="Hosts"
        assistant="hosts"
        to={figurePath(hosts.thing, hostsSilent > 0, "/hosts")}
        value={
          <>
            {hosts.online} <small>of {hosts.known} online</small>
          </>
        }
        detail={
          <Split
            parts={[
              { count: hosts.online, name: "online", tone: "ok" },
              { count: hostsSilent, name: "silent", tone: "warn" },
            ]}
            worst={worstName(hosts.thing, hostsSilent > 0)}
          />
        }
        tone={hostsSilent > 0 ? "warn" : undefined}
        help="Hosts that reported lately, of every host Veyra has seen while its metrics are kept. Silent ones sent nothing lately. When one is silent, the figure names it and opens it."
      />
      <Figure
        advanced
        label="Database instances"
        assistant="databases"
        to="/databases"
        value={databases.servers}
        detail={`${databases.databases} databases`}
        help="Database servers Veyra watches, and their databases without the system ones."
      />
      <Figure
        advanced
        label="Request volume"
        assistant="requests"
        to={explorePath("traces")}
        line={activity.map((point) => point.requests)}
        value={shortCount(requests.count)}
        detail={<span className={`ov-${changeTone(requests.change, false)}`}>{shortChange(requests.change)}</span>}
        help="HTTP requests the services answered in the time range, against the period of the same length before it."
      />
      <Figure
        label="Error rate"
        assistant="errors"
        to={figurePath(errorRatio.thing, errorTone !== undefined, exploreWith("traces", { show: "failed" }))}
        line={activity.map((point) => (point.requests && point.errors !== null ? point.errors / point.requests : null))}
        value={formatRatio(errorRatio.value)}
        detail={
          <span className={`ov-${changeTone(errorRatio.change, true)}`}>{shortChange(errorRatio.change, true)}</span>
        }
        tone={errorTone}
        help="The share of requests answered with a server error (5xx), and its change in percentage points. When it rises, the figure opens the service with the most errors."
      />
      <Figure
        label="Open alerts"
        assistant="alerts"
        to={figurePath(openAlerts.thing, alertsTone !== undefined, "/alerts")}
        value={alertsOpen}
        detail={`${openAlerts.critical} critical · ${openAlerts.warning} warning`}
        tone={alertsTone}
        help="Critical and warning alerts open now: critical means act now, a warning needs care within a day. Advice is left out; it is a recommendation. The figure opens the thing the worst one is about."
      />
      <Figure
        advanced
        label="Jobs succeeded"
        assistant="jobs"
        to={figurePath(jobs.thing, jobs.failed > 0, jobs.failed > 0 ? "/jobs?status=failing" : "/jobs")}
        value={formatRatio(jobs.succeededRatio)}
        detail={jobs.runs === 0 ? "no runs in the range" : `${jobs.failed} of ${jobs.runs} runs failed`}
        tone={jobs.failed > 0 ? "warn" : undefined}
        help="Job runs in the time range that succeeded, of all finished runs: SQL Server Agent jobs, and jobs recognised from traces. When one failed, the figure opens the job."
      />
      <Figure
        advanced
        label="Availability"
        assistant="availability"
        to="/alerts"
        value={availabilityWords(availability.ratio)}
        detail={`${availability.days} days · ${shortChange(availability.change, true)}`}
        help={`The share of the last ${availability.days} days in which no service had an open critical alert, from the alert history. Veyra does not probe services, so this is not an uptime check.`}
      />
    </section>
  );
}

/**
 * What needs attention: the open alerts, worst first, as the shell counts them; the first one with its sentence. The
 * alerts of one open incident are one line that opens the incident, with the things in it; every other line opens the
 * thing its alert is about (ADR 0058). It shows as many lines as fit in its tile, which its row may make taller
 * (VEY-81).
 *
 * @param props - The alerts, how many lines fit, and the body that measures it.
 * @returns The tile.
 */
export function NeedsAttention({
  alerts,
  shownAtMost,
  bodyRef,
}: {
  alerts: HomeAlert[];
  shownAtMost: number;
  bodyRef: RefObject<HTMLDivElement | null>;
}) {
  const [params] = useSearchParams();
  const lines = needsLines(alerts, useMayOpenIncidents());
  const shown = lines.slice(0, shownAtMost);
  const summaries = useIncidentSummaries(lines.flatMap((line) => (line.kind === "incident" ? [line.id] : [])));
  const now = new Date();
  const first = shown[0];

  return (
    <OverviewPanel
      title="Needs attention"
      to="/alerts"
      part="needs"
      help="The open alerts, critical first, numbered as the alert bell counts them. The alerts of one incident are one line, which opens the incident; any other line opens the thing its alert is about. Editors can ignore an alert with its bell-off button: this line, the rule on its target, or for a while."
      meta={`${alerts.length} open`}
      foot={<Link to="/alerts">All alerts →</Link>}
      flush
      bodyRef={bodyRef}
    >
      {shown.length === 0 ? (
        <p className="ov-empty">Nothing needs attention.</p>
      ) : (
        <ol className="ov-needs">
          {shown.map((line) =>
            line.kind === "incident" ? (
              <IncidentLine key={line.id} line={line} summary={summaries.get(line.id) ?? null} now={now} />
            ) : (
              <li key={line.alert.id} className={levelTone(line.alert.severity)}>
                <LevelMark level={line.alert.severity} n={line.alert.n} />
                <Link to={carryTime(alertTarget(line.alert), params)} className="ov-needs-what">
                  <b>{subjectLabel(line.alert)}</b>
                  <small>{ruleSummary(line.alert.rule, line.alert.threshold, line.alert.windowSeconds)}</small>
                </Link>
                <span className="ov-needs-value">
                  <b>{formatMeasure(line.alert.rule, line.alert.value)}</b>
                  <small>{formatAge(line.alert.since, now)}</small>
                </span>
                <IgnoreMenu
                  line={{ rule: line.alert.rule, kind: line.alert.kind, name: line.alert.name, part: line.alert.part }}
                />
                {line === first && (
                  <p className="ov-needs-why">
                    {ruleSentence(line.alert.rule, line.alert.severity, line.alert.threshold, line.alert.windowSeconds)}{" "}
                    <Link to={alertFixPath(line.alert.id)} aria-label="What it means and how to fix it">
                      How to fix<span aria-hidden="true"> ›</span>
                    </Link>
                  </p>
                )}
              </li>
            ),
          )}
        </ol>
      )}
    </OverviewPanel>
  );
}

/**
 * The line of an open incident (ADR 0058): its title, how many things it holds and its likely cause, and the things
 * themselves, each opening under the incident's strip.
 */
function IncidentLine({
  line,
  summary,
  now,
}: {
  line: Extract<NeedsLine, { kind: "incident" }>;
  summary: IncidentSummary | null;
  now: Date;
}) {
  const [params] = useSearchParams();
  const worst = line.alerts.some((alert) => alert.severity === "Critical") ? "bad" : "warn";
  const since = line.alerts.reduce(
    (earliest, alert) => (Date.parse(alert.since) < Date.parse(earliest) ? alert.since : earliest),
    line.alerts[0]?.since ?? now.toISOString(),
  );
  const cause = summary?.things[0];
  const names = [...new Set(line.alerts.map((alert) => subjectLabel(alert)))];

  return (
    <li className={`${worst} ov-needs-incident`}>
      <LevelMark level={worst === "bad" ? "Critical" : "Warning"} n={line.alerts[0]?.n} />
      <Link to={carryTime(incidentPath(line.id), params)} className="ov-needs-what">
        <b>{summary?.title ?? `${line.alerts.length} alerts on related things`}</b>
        <small>
          incident ·{" "}
          {summary && cause
            ? `${summary.things.length} things, one likely cause: ${cause.label} · ${ruleName(cause.rule).toLowerCase()}`
            : `${names.length} things`}
        </small>
      </Link>
      <span className="ov-needs-value">
        <b>{line.alerts.length} alerts</b>
        <small>{formatAge(since, now)}</small>
      </span>
      <p className="ov-needs-things" aria-label="In the incident">
        {summary
          ? summary.things.map((thing) => (
              <Link
                key={thingKey(thing)}
                className={thing.cause ? "ov-thing cause" : "ov-thing"}
                to={carryTime(incidentPath(line.id, thing), params)}
              >
                {thing.label}
              </Link>
            ))
          : names.map((name) => (
              <span key={name} className="ov-thing">
                {name}
              </span>
            ))}
      </p>
    </li>
  );
}

/**
 * One series of a tile's chart from the Overview's points.
 *
 * @param name - The series' name.
 * @param color - Its colour.
 * @param points - The Overview's points, oldest first.
 * @param value - The series' value at a point, or null for a gap.
 * @param more - Further settings of the series, such as a fill or the lead of its legend entry.
 * @returns The series.
 */
function seriesOf<T extends { at: string }>(
  name: string,
  color: string,
  points: T[],
  value: (point: T) => number | null,
  more: Partial<TimeSeries> = {},
): TimeSeries {
  return { name, color, points: points.map((point) => ({ at: point.at, value: value(point) })), ...more };
}

/**
 * Where a moment of a tile's chart leads: the screen with the details, over that step alone (ADR 0058).
 *
 * @param target - The screen.
 * @param says - What a click opens.
 * @returns The lead of each moment.
 */
function stepOf(target: string, says: string): LeadOf<TimeMoment> {
  return (moment) => ({ href: sliceHref(target, { from: moment.at, to: moment.until }), says });
}

/**
 * Requests and errors across services. A moment lists the requests of its step in Explore.
 *
 * @param props - The activity of the Overview.
 * @returns The chart.
 */
export function ActivityChart({ activity }: { activity: NonNullable<Overview["activity"]> }) {
  const points = activity.points;

  return (
    <div className="ov-chart">
      <TimeChart
        title="Request activity"
        format={(value) => shortCount(value)}
        height={chartLeast}
        series={[
          seriesOf("Requests", "var(--accent)", points, (point) => point.requests, { filled: true }),
          seriesOf("Server errors", "var(--error-fg)", points, (point) => point.errors),
        ]}
        moment={stepOf(explorePath("traces"), "Click to list the requests of this step")}
      />
    </div>
  );
}

/**
 * Telemetry arriving, by signal, as stacked bars. A bar reads the logs of its step, and each signal in the legend opens
 * its own tab of Explore over the range.
 *
 * @param props - The ingestion of the Overview.
 * @returns The bars.
 */
export function IngestionBars({ ingestion }: { ingestion: NonNullable<Overview["ingestion"]> }) {
  const [params] = useSearchParams();
  const points = ingestion.points;
  const tab = (signal: "logs" | "traces" | "metrics", says: string) => ({
    lead: { href: carryTime(explorePath(signal), params), says },
  });

  return (
    <div className="ov-chart">
      <TimeChart
        title="Telemetry ingestion"
        kind="bars"
        format={(value) => shortCount(value)}
        height={chartLeast}
        series={[
          seriesOf("Logs", "var(--accent)", points, (point) => point.logs, tab("logs", "Click to explore the logs")),
          seriesOf(
            "Spans",
            "var(--metric-violet)",
            points,
            (point) => point.spans,
            tab("traces", "Click to explore the traces"),
          ),
          seriesOf(
            "Metric points",
            "var(--info-fg)",
            points,
            (point) => point.points,
            tab("metrics", "Click to explore the metrics"),
          ),
        ]}
        moment={stepOf(explorePath("logs"), "Click to read the logs of this step")}
      />
    </div>
  );
}

/**
 * The hosts' resources. A moment lists the hosts over its step.
 *
 * @param props - The host trends of the Overview.
 * @returns The chart.
 */
export function HostTrendsChart({ hostTrends }: { hostTrends: NonNullable<Overview["hostTrends"]> }) {
  const points = hostTrends.points;

  return (
    <div className="ov-chart">
      <TimeChart
        title="Host resource trends"
        format={(value) => formatRatio(value)}
        max={1}
        height={chartLeast}
        series={[
          seriesOf("CPU, average", "var(--accent)", points, (point) => point.cpu),
          seriesOf("Memory, average", "var(--info-fg)", points, (point) => point.memory),
          seriesOf("Fullest disk", "var(--warning-fg)", points, (point) => point.disk),
        ]}
        moment={stepOf("/hosts", "Click to list the hosts of this step")}
      />
    </div>
  );
}

/** A column of a tile's table: optional columns leave a narrow tile, so the table never scrolls sideways. */
interface Head {
  title: string;
  numeric?: boolean;
  optional?: boolean;
}

/**
 * The class of a cell: numbers to the right, and optional columns marked so a narrow tile leaves them out.
 *
 * @param numeric - Whether it holds a number.
 * @param optional - Whether a narrow tile leaves it out.
 * @param more - Further classes, such as a tone.
 * @returns The class, or undefined.
 */
function cell(numeric: boolean, optional: boolean, more?: string): string | undefined {
  return [numeric ? "num" : "", optional ? "opt" : "", more ?? ""].filter(Boolean).join(" ") || undefined;
}

/** A small table with headings. */
function Table({ heads, children }: { heads: Head[]; children: ReactNode }) {
  return (
    <div className="ov-scroll">
      <table className="ov-table">
        <thead>
          <tr>
            {heads.map((head) => (
              <th key={head.title} scope="col" className={cell(head.numeric ?? false, head.optional ?? false)}>
                {head.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/**
 * The services, worst first.
 *
 * @param props - The services.
 * @returns The table.
 */
export function ServicesTable({ rows }: { rows: ServiceRow[] }) {
  return (
    <Table
      heads={[
        { title: "Service" },
        { title: "Status" },
        { title: "Req / min", numeric: true, optional: true },
        { title: "p95", numeric: true, optional: true },
        { title: "Errors", numeric: true },
      ]}
    >
      {rows.map((row) => (
        <tr key={`${row.environment ?? ""}/${row.name}`}>
          <td>
            <Link className="ov-name" to={`/services/${encodeURIComponent(row.name)}`}>
              {spokenName("service", row.name)}
            </Link>
          </td>
          <td>
            <HealthPill health={row.health} silent={row.silent} />
          </td>
          <td className={cell(true, true)}>{shortCount(row.requestsPerMinute)}</td>
          <td className={cell(true, true)}>{formatSeconds(row.p95Seconds)}</td>
          <td className={row.health === "Critical" ? "num ov-bad" : "num"}>{formatRatio(row.errorRatio)}</td>
        </tr>
      ))}
    </Table>
  );
}

/**
 * The infrastructure, worst first.
 *
 * @param props - The hosts and containers.
 * @returns The table.
 */
export function HostsTable({ rows }: { rows: HostRow[] }) {
  return (
    <Table
      heads={[
        { title: "Host" },
        { title: "Status" },
        { title: "CPU", numeric: true },
        { title: "RAM", numeric: true, optional: true },
        { title: "Disk", numeric: true },
        { title: "Apps", numeric: true, optional: true },
      ]}
    >
      {rows.map((row) => (
        <tr key={`${row.kind}/${row.name}`}>
          <td>
            <Link className="ov-name" to={hostPath(row)}>
              {spokenName(row.kind, row.name, row.parent)}
            </Link>
          </td>
          <td>
            <HealthPill health={row.health} silent={row.silent} />
          </td>
          <td className="num">
            <Percent ratio={row.cpuRatio} />
          </td>
          <td className={cell(true, true)}>
            <Percent ratio={row.memoryRatio} />
          </td>
          <td className="num">
            <Percent ratio={row.fullestDiskRatio} />
          </td>
          <td className={cell(true, true)}>{row.runsCount}</td>
        </tr>
      ))}
    </Table>
  );
}

/**
 * Every server's databases, worst first.
 *
 * @param props - The databases of the Overview.
 * @returns The table.
 */
export function DatabasesTable({ databases }: { databases: NonNullable<Overview["databases"]> }) {
  // Connections only where an engine reports them per database, so the column is left out when none does.
  const connections = databases.items.some((row) => row.connections !== null);

  return (
    <Table
      heads={[
        { title: "Database" },
        { title: "Status" },
        { title: "Size", numeric: true, optional: true },
        { title: "Growth / d", numeric: true, optional: true },
        { title: "Full backup", numeric: true },
        ...(connections ? [{ title: "Conn.", numeric: true, optional: true }] : []),
      ]}
    >
      {databases.items.map((row) => (
        <tr key={`${row.server}/${row.name}`}>
          <td>
            <Link
              className="ov-name"
              to={`/databases/${encodeURIComponent(row.engine)}/${encodeURIComponent(row.server)}/${row.late ? "backups" : "storage"}`}
              title={`${row.name} on ${row.server}`}
            >
              {row.name}
            </Link>
          </td>
          <td>
            <span
              className={
                row.late ? "ov-pill warn" : row.state === "Online" || row.state === null ? "ov-pill ok" : "ov-pill bad"
              }
              title={row.state === null ? "The engine reports no state for its databases" : undefined}
            >
              {row.late ? "Backup late" : row.state === "Online" ? "Healthy" : (row.state ?? "Reporting")}
            </span>
          </td>
          <td className={cell(true, true)}>{row.sizeBytes === null ? "—" : formatBytes(row.sizeBytes)}</td>
          <td className={cell(true, true)}>
            {row.growthBytesPerDay === null ? "—" : formatBytes(row.growthBytesPerDay)}
          </td>
          <td className={row.late ? "num ov-bad" : "num"}>
            {row.lastFullBackupAgeSeconds === null ? "—" : formatSpan(row.lastFullBackupAgeSeconds)}
          </td>
          {connections && <td className={cell(true, true)}>{row.connections ?? "—"}</td>}
        </tr>
      ))}
    </Table>
  );
}

/**
 * The latest run of each job.
 *
 * @param props - The pipelines, and the end of the window they were read for.
 * @returns The table.
 */
export function PipelinesTable({ pipelines, to }: { pipelines: NonNullable<Overview["pipelines"]>; to: string }) {
  // The window ends now, as the server answered, so ages count from there.
  const now = Date.parse(to);

  if (pipelines.length === 0) {
    return (
      <p className="ov-empty" data-panel-empty>
        No job ran in the time range.
      </p>
    );
  }

  return (
    <Table
      heads={[
        { title: "Job" },
        { title: "Last run" },
        { title: "Duration", numeric: true, optional: true },
        { title: "Status" },
      ]}
    >
      {pipelines.map((run) => (
        <tr key={`${run.server}/${run.name}`}>
          <td>
            <Link
              className="ov-name"
              to={
                run.jobId
                  ? `/jobs/${encodeURIComponent(run.jobId)}`
                  : `/databases/${encodeURIComponent(run.engine ?? "")}/${encodeURIComponent(run.server)}/jobs`
              }
              title={`${run.name} on ${run.server}`}
            >
              {run.name}
            </Link>
          </td>
          <td>{run.lastRunAt ? `${seenWords(run.lastRunAt, now)} ago` : "—"}</td>
          <td className={cell(true, true)}>{run.durationSeconds === null ? "—" : formatSpan(run.durationSeconds)}</td>
          <td>
            <span
              className={
                run.status === "Failed" ? "ov-pill bad" : run.status === "Running" ? "ov-pill info" : "ov-pill ok"
              }
            >
              {run.status === "Succeeded" ? "Success" : run.status}
            </span>
          </td>
        </tr>
      ))}
    </Table>
  );
}

/**
 * The agents, for Admins.
 *
 * @param props - The agents, null for anyone but an Admin, and the end of the window.
 * @returns The table.
 */
export function CollectorsTable({ collectors, to }: { collectors: Overview["collectors"]; to: string }) {
  // The window ends now, as the server answered, so ages count from there.
  const now = Date.parse(to);

  if (collectors === null) {
    return (
      <p className="ov-empty" data-panel-empty>
        Agents are listed for Admins, on Settings → Agents.
      </p>
    );
  }

  if (collectors.length === 0) {
    return (
      <p className="ov-empty" data-panel-empty>
        No agent is set up yet. Add one on Settings → Agents.
      </p>
    );
  }

  return (
    <Table
      heads={[
        { title: "Agent" },
        { title: "Last seen" },
        { title: "Queue", numeric: true, optional: true },
        { title: "Status" },
      ]}
    >
      {collectors.map((agent) => (
        <tr key={agent.name}>
          <td>
            <Link className="ov-name" to="/settings?section=Agents">
              {agent.name}
            </Link>
          </td>
          <td>{agent.lastSeenAt ? `${seenWords(agent.lastSeenAt, now)} ago` : "—"}</td>
          <td className={cell(true, true)} title="Agents do not report their queue yet">
            {agent.queue ?? "—"}
          </td>
          <td>
            <AgentPill state={agent.state} />
          </td>
        </tr>
      ))}
    </Table>
  );
}

/** An agent's state in the Agents page's words and colours: online in green, a problem in red, not yet connected in grey. */
function AgentPill({ state }: { state: AgentState }) {
  const words = agentStateWords(state);
  const tone = { ok: "ok", bad: "bad", wait: "off" }[words.tone];

  return <span className={`ov-pill ${tone}`}>{words.label}</span>;
}
