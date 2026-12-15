import { useSearchParams } from "react-router";

import type { AlertContext, AlertDetails, AlertDisk, AlertLatency, ServerError } from "../api/types";
import { formatRatio } from "../home/homeFormat";
import { formatClock, formatCount } from "../logs/format";
import { levelName } from "../logs/levelWords";
import { formatClockTime, formatRate, formatSeconds } from "../metrics/metricFormat";
import { carryTime } from "../time/carryTime";
import { SensitiveText } from "../ui/HiddenValue";
import { isHidden } from "../ui/hidden";
import { DataTable, RankedBars, type RankedItem, type TableColumn } from "../ui/instruments";
import { atMoment } from "./alertFormat";
import { around, errorQuery, exploreLogs, hostResources, messagePhrase, routePath, thingOf } from "./alertLeads";
import { formatDays, formatDiskShare, spokenName, subjectLabel } from "./ruleWords";

/*
 * The breakdowns behind an alert, drawn by the shared instruments (ADR 0058) for every look: its most frequent errors
 * as ranked bars that open their records in Explore, its service's slowest routes as a table whose rows open each
 * route, its host's disks as ranked bars that open the host's resources, the errors a database rule counted, the logs
 * around it, and the things it touches, each a row that opens its page. Each look puts them in its own cards.
 */

/** The service name the Veyra agent gives its own lines (ADR 0032). */
const agentService = "otelcol-contrib";

/** The words of a hidden message (ADR 0047), which a bar's name cannot draw as a lock. */
const hiddenWords = "Hidden message";

/** Props for the parts that take only the alert. */
export interface AlertPartProps {
  /** The alert. */
  alert: AlertDetails;
}

/**
 * The error messages the service logged most while the alert was open, most frequent first as the server counted them,
 * as ranked bars. A bar opens those records in Explore over the alert's time; a hidden message (ADR 0047) opens the
 * service's errors instead, since its words are not searched. For an agent losing telemetry, the warnings its agent
 * wrote (ADR 0032).
 */
export function TopErrorBars({ alert }: AlertPartProps) {
  const agent = alert.rule === "agent-loss";
  const window = {
    from: new Date(Date.parse(alert.openedAt) - alert.windowSeconds * 1000).toISOString(),
    to: alert.resolvedAt ?? alert.updatedAt,
  };
  const base = agent ? `service:${agentService} level>=warning` : errorQuery(alert);
  const items: RankedItem[] = alert.topErrors.map((group, index) => ({
    // A hidden message reads the same as the next hidden one (ADR 0047), so its place keeps the key apart.
    key: `${index} ${group.message}`,
    label: isHidden(group.message) ? hiddenWords : group.message,
    detail: `first ${formatClock(group.first)} · last ${formatClock(group.last)}`,
    value: group.count,
    tone: agent ? "warning" : "critical",
  }));

  return (
    <RankedBars
      title={agent ? "What the agent wrote" : "Most frequent errors"}
      items={items}
      format={(value) => `${formatCount(value)} records`}
      bar={(item) => {
        const message = alert.topErrors[items.indexOf(item)]?.message ?? "";
        const query = isHidden(message) ? base : `${base} ${messagePhrase(message)}`;

        return { href: exploreLogs(query, window), says: "Click for these records in Explore" };
      }}
    />
  );
}

/** Props for {@link RouteTable}. */
export interface RouteTableProps {
  /** The latency alert. */
  alert: AlertDetails;
  /** Its request durations, with the routes while it was open, slowest first. */
  latency: AlertLatency;
}

/** A route's p95 is slow from this, in seconds, and drawn red. */
const slowSeconds = 1;

/**
 * The service's routes while the alert was open, slowest first as the server ranked them, with their requests per
 * second, p95, and share of 5xx answers. A row opens the route's own page under its service, keeping the time range.
 */
export function RouteTable({ alert, latency }: RouteTableProps) {
  const [params] = useSearchParams();
  const service = alert.service ?? alert.block.name;
  const columns: TableColumn<AlertLatency["routes"][number]>[] = [
    {
      key: "route",
      title: "Route",
      cell: (route) => <code>{[route.method, route.route].filter(Boolean).join(" ")}</code>,
    },
    {
      key: "rate",
      title: "Requests/s",
      align: "end",
      priority: 2,
      cell: (route) => formatRate(route.requestsPerSecond),
    },
    {
      key: "p95",
      title: "p95",
      align: "end",
      cell: (route) => (
        <span className={route.p95Seconds !== null && route.p95Seconds >= slowSeconds ? "al-slow" : undefined}>
          {formatSeconds(route.p95Seconds)}
        </span>
      ),
    },
    { key: "errors", title: "5xx", align: "end", cell: (route) => formatRatio(route.serverErrorRatio) },
  ];

  return (
    <DataTable
      label="Slowest routes"
      columns={columns.map((column) => ({ ...column, sortable: false }))}
      rows={latency.routes}
      rowKey={(route) => `${route.method ?? ""} ${route.route}`}
      row={(route) => ({
        href: carryTime(routePath(service, route.method, route.route), params),
        says: "Click to open the route",
      })}
      sort={null}
      empty="The service sent no request durations with routes in this period."
    />
  );
}

/** Props for {@link DiskBars}. */
export interface DiskBarsProps {
  /** The disk alert. */
  alert: AlertDetails;
  /** Its disk, with the host's other disks, fullest first. */
  disk: AlertDisk;
}

/**
 * Every disk of the alert's host as it is now, fullest first as the server sent them, as ranked bars of the share in
 * use, the alert's own disk and any over 90% red. A bar opens the host's resources, keeping the time range.
 */
export function DiskBars({ alert, disk }: DiskBarsProps) {
  const [params] = useSearchParams();
  const items: RankedItem[] = disk.disks.map((other) => ({
    key: other.mountpoint,
    label: other.mountpoint === disk.mountpoint ? `${other.mountpoint} · this alert` : other.mountpoint,
    detail: other.daysUntilFull === null ? "steady" : `full in ${formatDays(other.daysUntilFull)}`,
    value: other.ratio,
    tone: other.mountpoint === disk.mountpoint || other.ratio >= 0.9 ? "critical" : "accent",
  }));

  return (
    <RankedBars
      title={`Disks of ${spokenName("host", alert.block.name)}`}
      items={items}
      format={formatDiskShare}
      max={1}
      bar={() => ({ href: carryTime(hostResources(alert.block.name), params), says: "Click for the host's disks" })}
    />
  );
}

/** Props for {@link ServerErrorTable}. */
export interface ServerErrorTableProps {
  /** The alert. */
  alert: AlertDetails;
  /** The errors its rule counted, newest first. */
  errors: ServerError[];
}

/**
 * The errors a database server's error rule counted (VEY-61), newest first: when Veyra read each, its number, its
 * severity, and what SQL Server said. A row stands for nothing more: SQL Server's errors have no page of their own.
 */
export function ServerErrorTable({ alert, errors }: ServerErrorTableProps) {
  const end = alert.resolvedAt ?? alert.updatedAt;

  return (
    <DataTable
      label={alert.rule === "db-login-failures" ? "Failures it counted" : "Errors it counted"}
      columns={[
        { key: "at", title: "Time", sortable: false, cell: (one: ServerError) => atMoment(one.at, end) },
        { key: "error", title: "Error", align: "end", sortable: false, cell: (one: ServerError) => one.error },
        {
          key: "severity",
          title: "Severity",
          align: "end",
          priority: 2,
          sortable: false,
          cell: (one: ServerError) => one.severity,
        },
        {
          key: "message",
          title: "Message",
          sortable: false,
          cell: (one: ServerError) => <SensitiveText value={one.message} />,
        },
      ]}
      rows={errors}
      rowKey={(one) => `${errors.indexOf(one)}-${one.at}-${one.error}`}
      row={() => null}
      sort={null}
      empty="None of them is stored any more; the server's Events tab shows what is left."
    />
  );
}

/** Props for the parts drawn from the alert's context. */
export interface ContextPartProps {
  /** What surrounds the alert. */
  context: AlertContext;
}

/**
 * The warnings and worse of the blocks the alert touches, around it, newest first as the server picked them. A row
 * opens Explore on the minute around the line, with the context's query, so the line is read among its neighbours.
 */
export function ContextLogTable({ context }: ContextPartProps) {
  type Line = AlertContext["logs"]["items"][number];

  return (
    <DataTable
      label="Logs around this"
      columns={[
        { key: "time", title: "Time", sortable: false, cell: (line: Line) => formatClockTime(line.timestamp) },
        {
          key: "level",
          title: "Level",
          sortable: false,
          cell: (line: Line) => (
            <span className={`cn-level ${line.severity.toLowerCase()}`}>{levelName[line.severity]}</span>
          ),
        },
        { key: "source", title: "Source", priority: 2, sortable: false, cell: (line: Line) => line.serviceName },
        {
          key: "message",
          title: "Message",
          main: true,
          sortable: false,
          cell: (line: Line) => <SensitiveText value={line.body} />,
        },
      ]}
      rows={context.logs.items}
      rowKey={(line) => String(line.id)}
      row={(line) => ({
        href: exploreLogs(context.logs.query, around(line.timestamp)),
        says: "Click to read it among its neighbours in Explore",
      })}
      sort={null}
    />
  );
}

/** How each health of a block is said and drawn. */
const healthWords = {
  critical: { words: "Critical", tone: "bad" },
  warning: { words: "Warning", tone: "warn" },
  silent: { words: "Silent", tone: "off" },
  ok: { words: "Healthy", tone: "ok" },
} as const;

/**
 * The alert's block and the blocks related to it, each with its state now, as the server listed them. A row opens the
 * thing's page (ADR 0058), keeping the time range.
 */
export function AffectedTable({ context }: ContextPartProps) {
  const [params] = useSearchParams();
  type Component = AlertContext["components"][number];

  return (
    <DataTable
      label="Affected"
      columns={[
        {
          key: "block",
          title: "Block",
          sortable: false,
          cell: (component: Component) => (
            <>
              {subjectLabel(component.block)}
              <small className="cn-table-sub">
                {component.block.kind}
                {component.relation === "host"
                  ? " · its host"
                  : component.relation === "runs-on-host"
                    ? " · runs on the host"
                    : ""}
              </small>
            </>
          ),
        },
        {
          key: "state",
          title: "State",
          sortable: false,
          cell: (component: Component) => (
            <span className={`cn-pill ${healthWords[component.health].tone}`}>
              {healthWords[component.health].words}
            </span>
          ),
        },
      ]}
      rows={context.components}
      rowKey={(component) => component.block.id}
      row={(component) => ({
        href: carryTime(thingOf(component.block), params),
        says: "Click to open its page",
      })}
      sort={null}
    />
  );
}
