import type { ReactNode, RefObject } from "react";
import { Link, useSearchParams } from "react-router";

import { IgnoreMenu } from "../alerts/IgnoreMenu";
import { alertFixPath } from "../alerts/rulePath";
import { formatMeasure, ruleSentence, ruleSummary, subjectLabel } from "../alerts/ruleWords";
import type { AgentState, HomeAlert, HostRow, Overview, ServiceRow } from "../api/types";
import { formatAge, formatBytes, formatRatio } from "../home/homeFormat";
import { LineChart } from "../metrics/LineChart";
import { formatSeconds, formatSpan } from "../metrics/metricFormat";
import { changeTone, changeWords, seenWords, shortCount } from "../resources/resourceFormat";
import { HealthPill } from "../resources/ResourceScreen";
import { MiniLine } from "../resources/MiniLine";
import { agentStateWords } from "../settings/monitoringFormat";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { OverviewPanel } from "./OverviewPanel";
import { StackedBars } from "./StackedBars";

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
}

/**
 * One figure tile: its name with its question mark, the figure, a line under it, and its trend when known. The whole
 * tile opens the screen behind the figure; its name is the link, so a screen reader hears where it leads.
 */
function Figure({ label, to, value, detail, help, tone, line, advanced = false }: FigureProps) {
  const [params] = useSearchParams();

  return (
    <div className={["ov-figure", tone, advanced ? "advanced-only" : ""].filter(Boolean).join(" ")}>
      <div className="ov-figure-name">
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
 * The figure strip of screenshot 5: eight figures in Advanced, four in Simple, wrapping to the width of its tile.
 *
 * @param props - The Overview, while it loads null.
 * @returns The figures.
 */
export function Figures({ overview }: { overview: Overview | null }) {
  if (!overview?.figures) {
    return <section className="ov-figures" aria-label="Figures" aria-busy="true" />;
  }

  const { services, hosts, databases, requests, errorRatio, openAlerts, jobs, availability } = overview.figures;
  const activity = overview.activity?.points ?? [];
  const alertsOpen = openAlerts.warning + openAlerts.caution;

  return (
    <section className="ov-figures" aria-label="Figures">
      <Figure
        label="Services healthy"
        to="/resources/services"
        value={
          <>
            {services.healthy} <small>/ {services.total}</small>
          </>
        }
        detail={`${services.warning} warning · ${services.caution} caution · ${services.silent} silent`}
        tone={services.warning > 0 ? "bad" : services.caution > 0 ? "warn" : undefined}
        help="Services without an open alert, of every service Veyra knows. Silent services sent nothing lately."
      />
      <Figure
        label="Hosts online"
        to="/resources/hosts"
        value={
          <>
            {hosts.online} <small>/ {hosts.known}</small>
          </>
        }
        detail={hosts.known > hosts.online ? `${hosts.known - hosts.online} silent` : "all reporting"}
        tone={hosts.known > hosts.online ? "warn" : undefined}
        help="Hosts and containers that reported lately, of every one Veyra has seen while its metrics are kept."
      />
      <Figure
        advanced
        label="Database instances"
        to="/resources/databases"
        value={databases.servers}
        detail={`${databases.databases} databases`}
        help="Database servers Veyra watches, and their databases without the system ones."
      />
      <Figure
        advanced
        label="Request volume"
        to="/traces"
        line={activity.map((point) => point.requests)}
        value={shortCount(requests.count)}
        detail={<span className={`ov-${changeTone(requests.change, false)}`}>{shortChange(requests.change)}</span>}
        help="HTTP requests the services answered in the time range, against the period of the same length before it."
      />
      <Figure
        label="Error rate"
        to="/traces?show=failed"
        line={activity.map((point) => (point.requests && point.errors !== null ? point.errors / point.requests : null))}
        value={formatRatio(errorRatio.value)}
        detail={
          <span className={`ov-${changeTone(errorRatio.change, true)}`}>{shortChange(errorRatio.change, true)}</span>
        }
        tone={changeTone(errorRatio.change, true) === "bad" ? "bad" : undefined}
        help="The share of requests answered with a server error (5xx), and its change in percentage points."
      />
      <Figure
        label="Open alerts"
        to="/alerts"
        value={alertsOpen}
        detail={`${openAlerts.warning} warning · ${openAlerts.caution} caution`}
        tone={openAlerts.warning > 0 ? "bad" : openAlerts.caution > 0 ? "warn" : undefined}
        help="Alerts open now, by severity. They become incidents when incidents arrive (VEY-69, step 5)."
      />
      <Figure
        advanced
        label="Jobs succeeded"
        to={jobs.failed > 0 ? "/jobs?status=failing" : "/jobs"}
        value={formatRatio(jobs.succeededRatio)}
        detail={jobs.runs === 0 ? "no runs in the range" : `${jobs.failed} of ${jobs.runs} runs failed`}
        tone={jobs.failed > 0 ? "warn" : undefined}
        help="Job runs in the time range that succeeded, of all finished runs: SQL Server Agent jobs, and jobs recognised from traces."
      />
      <Figure
        advanced
        label="Availability"
        to="/alerts"
        value={availabilityWords(availability.ratio)}
        detail={`${availability.days} days · ${shortChange(availability.change, true)}`}
        help={`The share of the last ${availability.days} days in which no service had an open warning, from the alert history. Veyra does not probe services, so this is not an uptime check.`}
      />
    </section>
  );
}

/**
 * What needs attention: the open alerts, worst first, as the shell counts them; the first one with its sentence. It
 * shows as many as fit in its tile, which its row may make taller (VEY-81).
 *
 * @param props - The alerts, how many fit, and the body that measures it.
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
  const now = new Date();
  const shown = alerts.slice(0, shownAtMost);
  const first = shown[0];

  return (
    <OverviewPanel
      title="Needs attention"
      to="/alerts"
      help="The open alerts, warnings first, numbered as the alert bell counts them. Open one for what it means and how to fix it. Editors can ignore one with its bell-off button: this line, the rule on its target, or for a while."
      meta={`${alerts.length} open`}
      foot={<Link to="/alerts">All alerts →</Link>}
      flush
      bodyRef={bodyRef}
    >
      {shown.length === 0 ? (
        <p className="ov-empty">Nothing needs attention.</p>
      ) : (
        <ol className="ov-needs">
          {shown.map((alert) => (
            <li key={alert.id} className={alert.severity === "Warning" ? "bad" : "warn"}>
              <span className="ov-n">{alert.n}</span>
              <Link to={`/alerts/${alert.id}`} className="ov-needs-what">
                <b>{subjectLabel(alert)}</b>
                <small>{ruleSummary(alert.rule, alert.threshold, alert.windowSeconds)}</small>
              </Link>
              <span className="ov-needs-value">
                <b>{formatMeasure(alert.rule, alert.value)}</b>
                <small>{formatAge(alert.since, now)}</small>
              </span>
              <IgnoreMenu line={{ rule: alert.rule, kind: alert.kind, name: alert.name, part: alert.part }} />
              {alert === first && (
                <p className="ov-needs-why">
                  {ruleSentence(alert.rule, alert.severity, alert.threshold, alert.windowSeconds)}{" "}
                  <Link to={alertFixPath(alert.id)}>What it means and how to fix it →</Link>
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </OverviewPanel>
  );
}

/** A series of the Overview as a chart line. */
function lineOf<T extends { at: string }>(label: string, points: T[], value: (point: T) => number | null) {
  const values = points.map((point) => ({ at: point.at, value: value(point) }));
  const known = values.filter((point) => point.value !== null);

  return { label, latest: known.at(-1)?.value ?? null, points: values };
}

/**
 * Requests and errors across services.
 *
 * @param props - The activity of the Overview.
 * @returns The chart.
 */
export function ActivityChart({ activity }: { activity: NonNullable<Overview["activity"]> }) {
  const points = activity.points;

  return (
    <div className="ov-chart">
      <LineChart
        title="Request activity"
        format={(value) => shortCount(value)}
        height={chartLeast}
        series={[
          { line: lineOf("Requests", points, (point) => point.requests), color: "var(--accent)", filled: true },
          { line: lineOf("Server errors", points, (point) => point.errors), color: "var(--error-fg)" },
        ]}
      />
    </div>
  );
}

/**
 * Telemetry arriving, by signal.
 *
 * @param props - The ingestion of the Overview.
 * @returns The bars.
 */
export function IngestionBars({ ingestion }: { ingestion: NonNullable<Overview["ingestion"]> }) {
  const points = ingestion.points;
  const clock = (at: string | undefined) => (at ? at.slice(11, 16) : "");

  return (
    <StackedBars
      title="Telemetry ingestion"
      steps={points.map((point) => clock(point.at))}
      labels={[clock(points[0]?.at), clock(points[Math.floor(points.length / 2)]?.at), "now"]}
      layers={[
        { name: "Logs", color: "var(--accent)", values: points.map((point) => point.logs) },
        { name: "Spans", color: "var(--metric-violet)", values: points.map((point) => point.spans) },
        { name: "Metric points", color: "var(--info-fg)", values: points.map((point) => point.points) },
      ]}
    />
  );
}

/**
 * The hosts' resources.
 *
 * @param props - The host trends of the Overview.
 * @returns The chart.
 */
export function HostTrendsChart({ hostTrends }: { hostTrends: NonNullable<Overview["hostTrends"]> }) {
  const points = hostTrends.points;

  return (
    <div className="ov-chart">
      <LineChart
        title="Host resource trends"
        format={(value) => formatRatio(value)}
        max={1}
        height={chartLeast}
        series={[
          { line: lineOf("CPU, average", points, (point) => point.cpu), color: "var(--accent)" },
          { line: lineOf("Memory, average", points, (point) => point.memory), color: "var(--info-fg)" },
          { line: lineOf("Fullest disk", points, (point) => point.disk), color: "var(--warning-fg)" },
        ]}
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
 * The applications, worst first.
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
            <Link className="ov-name" to={`/metrics/services/${encodeURIComponent(row.name)}`}>
              {row.name}
            </Link>
          </td>
          <td>
            <HealthPill health={row.health} silent={row.silent} />
          </td>
          <td className={cell(true, true)}>{shortCount(row.requestsPerMinute)}</td>
          <td className={cell(true, true)}>{formatSeconds(row.p95Seconds)}</td>
          <td className={row.health === "Warning" ? "num ov-bad" : "num"}>{formatRatio(row.errorRatio)}</td>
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
            <Link
              className="ov-name"
              to={
                row.kind === "host"
                  ? `/metrics/hosts/${encodeURIComponent(row.name)}`
                  : `/metrics?search=${encodeURIComponent(row.name)}`
              }
            >
              {row.name}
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
              to={`/metrics/databases/${encodeURIComponent(row.engine)}/${encodeURIComponent(row.server)}?tab=databases`}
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
                  : `/metrics/databases/${encodeURIComponent(run.engine ?? "")}/${encodeURIComponent(run.server)}?tab=jobs`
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
