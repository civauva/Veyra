import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation, useSearchParams } from "react-router";

import { rulePath } from "../../../alerts/rulePath";
import { containerPath, databasePath, engineName } from "../../../alerts/ruleWords";
import type { BlockHealth, MetricChart, MetricRange, MetricsOverview } from "../../../api/types";
import { useShell } from "../../../app/shellContext";
import { showPart } from "../../../metrics/database/drill";
import { LineChart } from "../../../metrics/LineChart";
import { metricChartLeads } from "../../../metrics/metricLeads";
import { unitFormat } from "../../../metrics/MetricBrowser";
import {
  formatAmount,
  formatCpuPercent,
  formatFull,
  formatRate,
  formatSeconds,
  formatShare,
} from "../../../metrics/metricFormat";
import { rangeOf } from "../../../metrics/metricRange";
import {
  metricShows,
  useMetricExplorer,
  type MetricExplorer,
  type MetricScope,
} from "../../../metrics/useMetricExplorer";
import { useMetricsOverview } from "../../../metrics/useMetricsOverview";
import { HelpTip } from "../../../ui/HelpTip";
import { partOfVeyraWords } from "../../../ui/hidden";
import { useIsAdmin } from "../../../session/useIsAdmin";
import { ScreenBar } from "../../../ui/ScreenBar";
import { useViewMode, type ViewMode } from "../../../ui/ViewToggle";
import { ConsoleIcon } from "../ConsoleIcon";
import { SqlFigure } from "../database/sqlParts";
import { BusyBox } from "../../../ui/BusyBox";
import { useAssistantPage } from "../../../assistant";
import { metricsAssistant } from "./ConsoleMetrics.assistant";
import "./consoleMetrics.css";
import { exploreWith } from "../../../explore/exploreAddress";
import { termText } from "../../../logs/queryText";
import { carryTime } from "../../../time/carryTime";
import { FineLine, useNeedsYou } from "../../../resources/needsYou";
import { shortCount } from "../../../resources/resourceFormat";
import { useNeedsYouLists } from "../../../resources/useNeedsYouLists";
import type { ResourcePages } from "../../../resources/useResourcePages";

/** The colours of the chart's lines in Console, in the order the server sends the lines. */
const lineColors = [
  "var(--accent)",
  "var(--info-fg)",
  "var(--cn-violet, #a78bfa)",
  "var(--warning-fg)",
  "var(--error-fg)",
  "var(--ok-fg)",
  "var(--metric-pink, #f472b6)",
  "var(--faint)",
];

/** Props for {@link ConsoleMetrics}. */
export interface ConsoleMetricsProps {
  /** Whether Explore draws the bar, the heading, and the query around it; false for a screen of its own. */
  embedded?: boolean;
  /** What Explore's query keeps the metrics to; null outside Explore, or when the query names none. */
  scope?: MetricScope | null;
  /** Inside Explore, the place in the query's card where the find box goes (VEY-241); null or left out to draw it here. */
  filterSlot?: HTMLElement | null;
}

/**
 * Console's Metrics (VEY-79, ADR 0029): the Overview of every host, service, database server, and container that sends
 * metrics, and the Explorer of every metric name: the server finds and ranks the names, charts the chosen one with what
 * to show, its split, and the service and host it keeps to, and works out each line's latest, average, and highest
 * value. Every choice lives in the address. The time range is the top bar's. Inside Explore (ADR 0058) it leaves its
 * bar and heading to Explore, and keeps to what Explore's query names.
 *
 * @param props - Whether it sits inside Explore, and what Explore's query keeps it to.
 */
export function ConsoleMetrics({ embedded = false, scope = null, filterSlot = null }: ConsoleMetricsProps) {
  const [params, setParams] = useSearchParams();
  const range = rangeOf(params);
  const explorer = params.get("tab") === "all";
  const [mode] = useViewMode();
  const advanced = mode === "advanced";
  const [copied, setCopied] = useState(false);

  useAssistantPage(metricsAssistant, null, null);

  function tab(all: boolean) {
    const next = new URLSearchParams(params);

    if (all) {
      next.set("tab", "all");
    } else {
      for (const key of ["tab", "metric", "show", "split", "service", "host", "find"]) {
        next.delete(key);
      }
    }

    setParams(next, { replace: true });
  }

  return (
    <MetricsFrame embedded={embedded} mode={mode}>
      {!embedded && <ScreenBar trail={[{ label: "Metrics" }]} view />}
      <div className={embedded ? "cn-head mx-embedded-head" : "cn-head"}>
        <div>
          {!embedded && <h1>Metrics</h1>}
          <p>
            {explorer
              ? "Every metric Veyra receives. Pick one, choose what to show, and split it by an attribute."
              : "Every host, service, database server, and container that sends metrics, and how each is doing now."}
          </p>
        </div>
        <div className="cn-head-actions">
          <button
            type="button"
            className="cn-button"
            onClick={() => {
              void navigator.clipboard?.writeText(window.location.href);
              setCopied(true);
            }}
          >
            {copied ? "Link copied" : "Copy link"}
          </button>
        </div>
      </div>

      {(advanced || explorer) && (
        <div className="cn-tabs mx-tabs" role="tablist" aria-label="Views" data-assistant-part="views">
          <button type="button" role="tab" aria-selected={!explorer} onClick={() => tab(false)}>
            Overview
          </button>
          <button type="button" role="tab" aria-selected={explorer} onClick={() => tab(true)}>
            Explorer
          </button>
        </div>
      )}

      {explorer ? (
        <Explorer range={range} scope={scope} />
      ) : (
        <Overview range={range} advanced={advanced} scope={scope} filterSlot={embedded ? filterSlot : null} />
      )}
    </MetricsFrame>
  );
}

/**
 * The screen around the metrics: a screen of its own, or a part of Explore's.
 *
 * @param props.embedded - Whether it sits inside Explore, whose root says the view.
 * @param props.mode - The view, said on the screen of its own so its Advanced parts stay out of Simple (VEY-242).
 * @param props.children - The metrics.
 */
function MetricsFrame({ embedded, mode, children }: { embedded: boolean; mode: ViewMode; children: ReactNode }) {
  return embedded ? (
    <section className="sq mx cn-embedded" aria-label="Metrics">
      {children}
    </section>
  ) : (
    <main className="cn-screen sq mx" data-view={mode}>
      {children}
    </main>
  );
}

/** Props for {@link Overview}. */
interface OverviewProps {
  /** The range of the overview. */
  range: MetricRange;
  /** Whether the Advanced view is on, which adds the usage figures. */
  advanced: boolean;
  /** What Explore's query keeps the metrics to, or null. */
  scope: MetricScope | null;
  /** Where the find box goes instead of above the tables, as Explore's query card; null to draw it here. */
  filterSlot: HTMLElement | null;
}

/** The figures, the search, and a table per kind of block, as the server found and counted them. */
function Overview({ range, advanced, scope, filterSlot }: OverviewProps) {
  const admin = useIsAdmin();
  const [params, setParams] = useSearchParams();
  // A service or host Explore's query names keeps the cards to exactly it, on the server; the find box then shows the
  // query's words instead of its own (ADR 0058).
  const named = scope?.service ?? scope?.host ?? null;
  const search = named === null ? (params.get("search") ?? "") : "";
  const { status } = useShell();
  const needs = useNeedsYou(params);
  const { data, error } = useMetricsOverview(
    range,
    search,
    scope?.environment ?? status.environment,
    scope ? { service: scope.service, host: scope.host } : null,
  );

  function find(words: string) {
    const next = new URLSearchParams(params);

    if (words) {
      next.set("search", words);
    } else {
      next.delete("search");
    }

    setParams(next, { replace: true });
  }

  const findBox = (
    <div className="mx-find" data-assistant-part="find">
      <input
        type="search"
        className="cn-find"
        aria-label="Find a host or service"
        placeholder="Find a host or service"
        value={named ?? search}
        readOnly={named !== null}
        title={named !== null ? "From the query" : undefined}
        onChange={(event) => find(event.target.value)}
      />
    </div>
  );

  return (
    <>
      {error && (
        <p className="cn-error" role="alert">
          {data ? `Could not refresh: ${error}.` : `Metrics could not be read: ${error}`}
        </p>
      )}
      {data && <OverviewFigures overview={data} advanced={advanced} />}
      {/* Inside Explore the find box sits with the query, in its card, not between the figures and the tables. */}
      {filterSlot ? createPortal(findBox, filterSlot) : findBox}
      {!data ? (
        !error && <BusyBox message="Reading the metrics…" />
      ) : !data.summary.anySent ? (
        <p className="cn-empty">
          No metrics yet. Point the OpenTelemetry SDK of a service, or a Collector with the hostmetrics receiver, at
          Veyra; hosts and services show here within a minute.
          {admin && (
            <>
              {" "}
              <Link to="/settings?section=Agents">Watch a host</Link> or{" "}
              <Link to="/settings?section=Databases">add a database server</Link>.
            </>
          )}
        </p>
      ) : (
        <OverviewTables
          overview={data}
          search={search}
          // Simple lists the hosts and services that need you (VEY-242); a service or host the query names is shown
          // whatever its health, as are the tables of Advanced.
          needs={needs && named === null}
          environment={scope?.environment ?? status.environment}
        />
      )}
    </>
  );
}

/** The strip of the overview's figures, as the server counted them. */
function OverviewFigures({ overview, advanced }: { overview: MetricsOverview; advanced: boolean }) {
  const { summary, usage } = overview;

  return (
    <section
      className={advanced ? "sq-figures mx-figures-wide" : "sq-figures mx-figures"}
      aria-label="Figures"
      data-assistant-part="figures"
    >
      <SqlFigure
        label="Hosts"
        value={summary.hosts}
        detail={summary.fillingDisks === 0 ? "disks steady" : `${summary.fillingDisks} disks filling`}
        tone={summary.fillingDisks > 0 ? "warn" : undefined}
        help="Hosts sending metrics from the Collector's hostmetrics receiver, and how many of them have a disk that is full within 30 days at the pace of its last day."
        onOpen={() => showPart("mx-hosts-card")}
      />
      <SqlFigure
        label="Services"
        value={summary.services}
        detail="with metrics"
        help="Services sending HTTP server or runtime metrics from their OpenTelemetry SDK."
        onOpen={() => showPart("mx-services-card")}
      />
      <SqlFigure
        label="Databases"
        value={summary.databases}
        detail={summary.databases === 1 ? "server" : "servers"}
        help="Database servers a Collector or a Veyra agent reads, such as SQL Server and PostgreSQL."
        onOpen={() => showPart("mx-databases-card")}
      />
      <SqlFigure
        label="Containers"
        value={summary.containers}
        detail={summary.restarting === 0 ? "none restarting" : `${summary.restarting} restarting`}
        tone={summary.restarting > 0 ? "warn" : undefined}
        help="Docker containers from the Collector's docker_stats receiver, and how many restarted in the range."
        // Simple draws no table of containers (VEY-242), so there the figure opens their own list.
        href={advanced ? undefined : "/containers"}
        onOpen={advanced ? () => showPart("mx-containers-card") : undefined}
      />
      {advanced && (
        <>
          <SqlFigure
            label="Series"
            value={usage.series === null ? "—" : usage.series.toLocaleString("en")}
            detail={`of ${usage.maxSeries.toLocaleString("en")}`}
            help={leftOut(
              usage.series,
              "Each metric name with one set of attributes is one series. Points of new series beyond the limit are dropped, so a count near it needs a look, often at an attribute with too many values.",
            )}
          />
          <SqlFigure
            label="Points"
            value={formatRate(usage.pointsPerSecond)}
            detail="per second"
            help={leftOut(
              usage.pointsPerSecond,
              "Metric points received per second over the last 5 minutes, from every sender. A sudden fall can mean a sender stopped.",
            )}
          />
          <SqlFigure
            label="Storage"
            value={formatAmount(usage.usedBytes)}
            detail={`${usage.retentionDays} days kept`}
            help={leftOut(
              usage.usedBytes,
              "The disk space metrics take in PostgreSQL, series and points with their indexes. Points are dropped after the days kept.",
            )}
          />
        </>
      )}
    </section>
  );
}

/**
 * A figure's explanation, with why it is missing when the server left it out: storage figures cover the whole
 * installation, so a person whose teams see only part of it gets none (ADR 0047).
 */
function leftOut(value: number | null, help: string): string {
  return value === null ? `${help} ${partOfVeyraWords}` : help;
}

/** Props for {@link OverviewTables}. */
interface OverviewTablesProps {
  /** The overview, whose tables Advanced shows in full. */
  overview: MetricsOverview;
  /** The words the find box keeps the tables to. */
  search: string;
  /** Whether the hosts and services are those that need you, read from their lists, as Simple shows them (VEY-242). */
  needs: boolean;
  /** The environment the lists keep to, or null for all. */
  environment: string | null;
}

/** One table per kind of block, in the order the server sent them; in Simple, the hosts and services that need you. */
function OverviewTables({ overview, search, needs, environment }: OverviewTablesProps) {
  const [params] = useSearchParams();
  const { hosts, services, databases, containers } = overview;

  if (!needs && hosts.length + services.length + databases.length + containers.length === 0) {
    return <p className="cn-empty">No host or service matches “{search}”.</p>;
  }

  return (
    <div className="mx-tables" data-assistant-part="tables">
      {needs && <NeedsYouTables search={search} environment={environment} />}
      {!needs && hosts.length > 0 && (
        <Table
          id="mx-hosts"
          title="Hosts"
          help="Each host: CPU and memory over the last 5 minutes, its fullest disk, and when a disk is full at the pace of its last day. Open one for its charts."
          heads={["Host", "CPU", "Memory", "Fullest disk", "Disks"]}
        >
          {hosts.map((host) => (
            <tr key={host.name}>
              <td>
                <Link className="cn-table-name" to={`/hosts/${encodeURIComponent(host.name)}`}>
                  {host.name}
                </Link>
                <span className="cn-table-sub">{host.os ?? host.environment ?? "—"}</span>
              </td>
              <td className="num">{formatShare(host.cpuRatio)}</td>
              <td className="num">{formatShare(host.memoryRatio)}</td>
              <td className="num">
                {host.fullestDisk ? `${host.fullestDisk.mountpoint} ${formatShare(host.fullestDisk.ratio)}` : "—"}
              </td>
              <td className={host.fillingDisk ? "num cn-warn" : "num sq-muted"}>
                {host.fillingDisk ? (
                  // A disk filling leads to what it means and how to fix it (VEY-83).
                  <Link
                    className="mx-cell-link"
                    to={`${rulePath("disk-filling", { kind: "host", name: host.name })}#fix`}
                  >
                    {formatFull(host.fillingDisk.daysUntilFull)}
                  </Link>
                ) : (
                  formatFull(null)
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {!needs && services.length > 0 && (
        <Table
          id="mx-services"
          title="Services"
          help="Each service: HTTP requests per second, the 95th percentile of their duration, and the share answered with a 5xx status, over the last 5 minutes, from http.server.request.duration."
          heads={["Service", "Requests/s", "p95", "5xx", "Instances"]}
        >
          {services.map((service) => (
            <tr key={`${service.name}-${service.environment ?? ""}`}>
              <td>
                <Link className="cn-table-name" to={`/services/${encodeURIComponent(service.name)}`}>
                  {service.name}
                </Link>
                <span className="cn-table-sub">{service.runtime ?? service.environment ?? "—"}</span>
              </td>
              <td className="num">{formatRate(service.requestsPerSecond)}</td>
              <td className="num">{formatSeconds(service.p95Seconds)}</td>
              <td className={(service.serverErrorRatio ?? 0) > 0.01 ? "num cn-bad" : "num"}>
                <Link
                  className="mx-cell-link"
                  to={carryTime(
                    exploreWith("traces", { q: termText("service", service.name), show: "failed" }),
                    params,
                  )}
                >
                  {formatShare(service.serverErrorRatio)}
                </Link>
              </td>
              <td className="num">{service.instances}</td>
            </tr>
          ))}
        </Table>
      )}
      {!needs && databases.length > 0 && (
        <Table
          id="mx-databases"
          title="Database servers"
          help="Each database server: requests per second, connections, sessions blocked now, and failed SQL Server Agent jobs. Open one for its own screen."
          heads={["Server", "Requests/s", "Connections", "Blocked", "Failed jobs"]}
        >
          {databases.map((database) => (
            <tr key={`${database.engine}-${database.server}`}>
              <td>
                <Link className="cn-table-name" to={databasePath(`${database.engine} ${database.server}`)}>
                  {database.server}
                </Link>
                <span className="cn-table-sub">{engineName(database.engine)}</span>
              </td>
              <td className="num">{formatRate(database.batchRequests ?? database.commitsPerSecond)}</td>
              <td className="num">{database.connections ?? "—"}</td>
              <td className={(database.blocked ?? 0) > 0 ? "num cn-bad" : "num"}>
                <Link className="mx-cell-link" to={`${databasePath(`${database.engine} ${database.server}`)}/blocking`}>
                  {database.blocked ?? "—"}
                </Link>
              </td>
              <td className={database.failedJobs > 0 ? "num cn-bad" : "num"}>
                <Link className="mx-cell-link" to={`${databasePath(`${database.engine} ${database.server}`)}/jobs`}>
                  {database.failedJobs}
                </Link>
              </td>
            </tr>
          ))}
        </Table>
      )}
      {!needs && containers.length > 0 && (
        <Table
          id="mx-containers"
          title="Containers"
          help="Each container: CPU over the last 5 minutes as a share of one CPU, memory of its limit, and restarts in the range."
          heads={["Container", "CPU", "Memory", "Restarts"]}
        >
          {containers.map((container) => (
            <tr key={`${container.host ?? ""}-${container.name}`}>
              <td>
                {container.host ? (
                  <Link
                    className="cn-table-name"
                    to={containerPath({ kind: "container", name: container.name, part: container.host })}
                  >
                    {container.name}
                  </Link>
                ) : (
                  container.name
                )}
                <span className="cn-table-sub">{container.host ?? container.image ?? "—"}</span>
              </td>
              <td className="num">{formatCpuPercent(container.cpuPercent)}</td>
              <td className="num">{formatShare(container.memoryRatio)}</td>
              <td className={(container.restarts ?? 0) > 1 ? "num cn-warn" : "num"}>
                {(container.restarts ?? 0) > 1 ? (
                  <Link
                    className="mx-cell-link"
                    to={`${rulePath("container-restarts", { kind: "container", name: container.name, part: container.host })}#fix`}
                  >
                    {container.restarts}
                  </Link>
                ) : (
                  (container.restarts ?? "—")
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}

/** Props for {@link Table}. */
interface TableProps {
  /** The heading's element ID. */
  id: string;
  /** The panel's name. */
  title: string;
  /** What it shows, for its question mark. */
  help: string;
  /** The column heads; every one after the first is a number. */
  heads: string[];
  /** The rows. */
  children: ReactNode;
  /** What follows the table, such as how many more are fine in Simple. */
  after?: ReactNode;
}

/** A panel with a table of blocks, its first column the block and the rest its numbers. */
function Table({ id, title, help, heads, children, after }: TableProps) {
  return (
    <section id={`${id}-card`} className="cn-card" aria-labelledby={id} tabIndex={-1}>
      <header>
        <h2 id={id}>{title}</h2>
        <HelpTip label={title}>{help}</HelpTip>
      </header>
      <div className="cn-table-scroll">
        <table className="cn-table">
          <thead>
            <tr>
              {heads.map((head, index) => (
                <th key={head} scope="col" className={index === 0 ? undefined : "num"}>
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
      {after}
    </section>
  );
}

/** Props for {@link NeedsYouTables}. */
interface NeedsYouTablesProps {
  /** The words the find box keeps the lists to. */
  search: string;
  /** The environment the lists keep to, or null for all. */
  environment: string | null;
}

/**
 * The hosts and the services that need you, as Simple shows them (VEY-242): the server's Hosts and Services lists,
 * asked for only what is critical, warning, or silent, worst first, each with how many more are fine and a way to show
 * them all. The menu's counts say how many there are; a search narrows the lists but not the counts, so then the line
 * is left out.
 */
function NeedsYouTables({ search, environment }: NeedsYouTablesProps) {
  const needs = useNeedsYouLists(search, environment);
  const hosts = needs.hosts.list;
  const services = needs.services.list;
  const databases = needs.databases.list;
  const fineHosts = needs.hosts.fine;
  const fineServices = needs.services.fine;
  const fineDatabases = needs.databases.fine;

  return (
    <>
      <Table
        id="mx-hosts"
        title="Hosts that need you"
        help="Hosts with an open critical alert or warning, or that reported nothing for 5 minutes, worst first: CPU, memory, and the fullest disk over the range. Advanced lists every host. Open one for its charts."
        heads={["Host", "CPU", "Memory", "Fullest disk", "Health"]}
        after={<NeedsYouFoot list={hosts} fine={fineHosts} />}
      >
        {hosts.items.map((host) => (
          <tr key={host.name}>
            <td>
              <Link className="cn-table-name" to={`/hosts/${encodeURIComponent(host.name)}`}>
                {host.name}
              </Link>
              <span className="cn-table-sub">{host.os ?? "—"}</span>
            </td>
            <td className="num">{formatShare(host.cpuRatio)}</td>
            <td className="num">{formatShare(host.memoryRatio)}</td>
            <td className="num">{formatShare(host.fullestDiskRatio)}</td>
            <td className="num">
              <HealthWord health={host.health} silent={host.silent} name={host.name} />
            </td>
          </tr>
        ))}
      </Table>
      <Table
        id="mx-services"
        title="Services that need you"
        help="Services with an open critical alert or warning, or that sent nothing for 2 hours, worst first: requests per minute, the 95th percentile of their duration, and the share of server errors over the range. Advanced lists every service."
        heads={["Service", "Req / min", "p95", "Errors", "Health"]}
        after={<NeedsYouFoot list={services} fine={fineServices} />}
      >
        {services.items.map((service) => (
          <tr key={`${service.name}-${service.environment ?? ""}`}>
            <td>
              <Link className="cn-table-name" to={`/services/${encodeURIComponent(service.name)}`}>
                {service.name}
              </Link>
              <span className="cn-table-sub">{service.environment ?? "—"}</span>
            </td>
            <td className="num">{shortCount(service.requestsPerMinute)}</td>
            <td className="num">{formatSeconds(service.p95Seconds)}</td>
            <td className="num">{formatShare(service.errorRatio)}</td>
            <td className="num">
              <HealthWord health={service.health} silent={service.silent} name={service.name} />
            </td>
          </tr>
        ))}
      </Table>
      <Table
        id="mx-databases"
        title="Database servers that need you"
        help="Database servers with an open critical alert or warning, or that reported nothing for 5 minutes, worst first: sessions blocked now, databases without a recent full backup, and CPU. Advanced lists every server. Open one for its own screen."
        heads={["Server", "Blocked", "Late backups", "CPU", "Health"]}
        after={<NeedsYouFoot list={databases} fine={fineDatabases} />}
      >
        {databases.items.map((database) => (
          <tr key={`${database.engine}-${database.server}`}>
            <td>
              <Link className="cn-table-name" to={databasePath(`${database.engine} ${database.server}`)}>
                {database.server}
              </Link>
              <span className="cn-table-sub">{engineName(database.engine)}</span>
            </td>
            <td className="num">{database.blockingChains ?? "—"}</td>
            <td className="num">{database.lateBackups ?? "—"}</td>
            <td className="num">{formatShare(database.cpuRatio)}</td>
            <td className="num">
              <HealthWord health={database.health} silent={database.silent} name={database.server} />
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}

/** Props for {@link NeedsYouFoot}. */
interface NeedsYouFootProps {
  /** The list of what needs you, as far as it is loaded. */
  list: ResourcePages<unknown, unknown>;
  /** How many more are fine, or null when not known. */
  fine: number | null;
}

/** Under a table of what needs you: that nothing does, how many more are fine, and the next page. */
function NeedsYouFoot({ list, fine }: NeedsYouFootProps) {
  return (
    <>
      {list.error && (
        <p className="cn-error mx-needs-note" role="alert">
          {list.error}
        </p>
      )}
      {!list.loading && !list.error && list.items.length === 0 && (
        <p className="cn-empty mx-needs-note">Nothing needs you.</p>
      )}
      {(fine !== null || list.more) && (
        <footer className="mx-needs-foot">
          <FineLine fine={fine} className="mx-fine" />
          {list.more && (
            <button type="button" className="link-button" disabled={list.loading} onClick={list.loadMore}>
              Load more
            </button>
          )}
        </footer>
      )}
    </>
  );
}

/** Props for {@link HealthWord}. */
interface HealthWordProps {
  /** The health from the alert rules. */
  health: BlockHealth;
  /** Whether nothing arrived for a while, which says more than the health. */
  silent: boolean;
  /** The block's name, as its alerts name it. */
  name: string;
}

/** A block's health in a word; critical or warning opens its open alerts, with what each means and how to fix it. */
function HealthWord({ health, silent, name }: HealthWordProps) {
  if (silent) {
    return <span className="cn-pill">Silent</span>;
  }

  if (health === "Critical" || health === "Warning") {
    return (
      <Link
        className={`cn-pill ${health === "Critical" ? "bad" : "warn"}`}
        to={`/alerts?${new URLSearchParams({ state: "open", q: name }).toString()}`}
        title={`Open alerts of ${name}`}
      >
        {health}
      </Link>
    );
  }

  return <span className="cn-pill">{health === "Ok" ? "Healthy" : "Unknown"}</span>;
}

/** The metric names beside the chosen metric's chart and its lines' figures. */
function Explorer({ range, scope }: { range: MetricRange; scope: MetricScope | null }) {
  const explorer = useMetricExplorer(range, scope);
  const { metric, names, chart } = explorer;
  // While another service, host, or show of the same metric is read, the last chart stays, dimmed, with its choices,
  // so a box being typed in is not taken away mid-word (VEY-265).
  const [last, setLast] = useState<{ metric: string; chart: MetricChart } | null>(null);

  if (metric && chart.data && last?.chart !== chart.data) {
    setLast({ metric, chart: chart.data });
  }

  const reading = chart.data === null && !chart.notFound && !chart.error;
  const shown = chart.data ?? (reading && last?.metric === metric ? last.chart : null);

  return (
    <div className="mx-explorer">
      <section className="cn-card mx-names" aria-labelledby="mx-names" data-assistant-part="names">
        <header>
          <h2 id="mx-names">Metrics</h2>
          <HelpTip label="Metrics">
            Every metric name Veyra received in the range. The server finds the names that hold the words and ranks
            them, closest first. Pick one to chart it.
          </HelpTip>
        </header>
        <div className="sq-pad mx-names-find">
          <input
            type="search"
            className="cn-find"
            aria-label="Find a metric"
            placeholder="Find a metric, for example http"
            value={explorer.search}
            onChange={(event) => explorer.update({ find: event.target.value })}
          />
        </div>
        <ul className="mx-name-list" aria-label="Metric names">
          {(names.data ?? []).map((name) => (
            <li key={name.name}>
              <button
                type="button"
                aria-pressed={name.name === metric}
                onClick={() =>
                  explorer.update({ metric: name.name, show: null, split: null, service: null, host: null })
                }
              >
                <b>{name.name}</b>
                <small>{[name.kind, name.unit || null, `${name.series} series`].filter(Boolean).join(" · ")}</small>
              </button>
            </li>
          ))}
        </ul>
        {names.data && names.data.length === 0 && <p className="cn-empty">No metric name holds “{explorer.search}”.</p>}
        <footer>
          <span>Found and ranked by the server</span>
        </footer>
      </section>

      <div className="mx-chart-side" data-assistant-part="chart" aria-busy={shown !== null && reading}>
        {!metric ? (
          <p className="cn-empty mx-pick">Pick a metric to chart it.</p>
        ) : shown ? (
          <ChartPanels chart={shown} explorer={explorer} />
        ) : chart.notFound ? (
          <p className="cn-empty mx-pick">No series of {metric} in the range.</p>
        ) : (
          <p className="cn-empty mx-pick">
            {chart.error ? `Could not chart ${metric}: ${chart.error}` : `Charting ${metric}…`}
          </p>
        )}
      </div>
    </div>
  );
}

/** Props for {@link ChartPanels}. */
interface ChartPanelsProps {
  /** The chart the server drew. */
  chart: MetricChart;
  /** The explorer's choices and how to change them. */
  explorer: MetricExplorer;
}

/** The choices of the chart, the chart with its legend, and the table of its lines with their figures. */
function ChartPanels({ chart, explorer }: ChartPanelsProps) {
  const format = unitFormat(chart.unit, chart.show);
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const leads = metricChartLeads(pathname, params, chart);
  const sources = explorer.selected?.sources ?? [];
  const bucket =
    chart.bucketSeconds >= 60 ? `${Math.round(chart.bucketSeconds / 60)}-minute` : `${chart.bucketSeconds}-second`;

  return (
    <>
      <div className="tr-filters mx-choices" role="group" aria-label="Chart">
        <div className="cn-seg" role="group" aria-label="Show">
          {metricShows[chart.kind].map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === chart.show}
              onClick={() => explorer.update({ show: option })}
            >
              {option === "value" ? "Value" : option === "rate" ? "Rate" : option}
            </button>
          ))}
        </div>
        <label className={chart.split ? "cn-filter on" : "cn-filter"}>
          <span>Split by:</span>
          <select
            aria-label="Split by"
            value={chart.split ?? ""}
            onChange={(event) => explorer.update({ split: event.target.value || null })}
          >
            <option value="">Nothing</option>
            {chart.splitKeys.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </label>
        <ChoiceBox
          label="Service"
          value={explorer.service}
          options={sources}
          onChange={(service) => explorer.update({ service })}
        />
        <ChoiceBox
          label="Host"
          value={explorer.host}
          options={sources}
          onChange={(host) => explorer.update({ host })}
        />
      </div>

      <section className="cn-card" aria-labelledby="mx-chart">
        <header>
          <h2 id="mx-chart">
            {chart.name} · {chart.show}
          </h2>
          <HelpTip label={`${chart.name} chart`}>
            {chart.split === null ? "One line for all its series" : `One line per ${chart.split}, at most eight`}, as
            the server works it out in each step of the range
            {explorer.service ? `, for the service ${explorer.service}` : ""}
            {explorer.host ? `, on the host ${explorer.host}` : ""}. {explorer.selected?.description ?? ""}
          </HelpTip>
          <span className="cn-meta">
            {chart.kind} · {chart.unit || "no unit"} · {bucket} buckets
          </span>
        </header>
        <div className="sq-chart">
          <LineChart
            title={`${chart.name} ${chart.show}`}
            height={260}
            format={format}
            series={chart.lines.map((line, index) => ({
              line,
              color: lineColors[index % lineColors.length] ?? "",
              lead: leads.line(line.label),
            }))}
            moment={leads.moment}
          />
        </div>
      </section>

      <section className="cn-card" aria-labelledby="mx-series">
        <header>
          <h2 id="mx-series">Series</h2>
          <HelpTip label="Series">
            Each line of the chart with its latest value, and its average and highest over the range. The server works
            them out from the same steps the chart draws.
          </HelpTip>
          <span className="cn-meta">in the order the server sent them</span>
        </header>
        <div className="cn-table-scroll">
          <table className="cn-table" aria-label="Series">
            <thead>
              <tr>
                <th scope="col">{chart.split ?? "Series"}</th>
                <th scope="col" className="num">
                  Now
                </th>
                <th scope="col" className="num">
                  Average
                </th>
                <th scope="col" className="num">
                  Highest
                </th>
              </tr>
            </thead>
            <tbody>
              {chart.lines.map((line, index) => (
                <tr key={line.label}>
                  <th scope="row" className="mx-line">
                    <span>
                      <i style={{ background: lineColors[index % lineColors.length] }} aria-hidden="true" />
                      {line.label}
                    </span>
                  </th>
                  <td className="num">{line.latest === null ? "—" : format(line.latest)}</td>
                  <td className="num">{line.average === null ? "—" : format(line.average)}</td>
                  <td className="num">{line.highest === null ? "—" : format(line.highest)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

/** Props for {@link ChoiceBox}. */
interface ChoiceBoxProps {
  /** What it chooses, such as "Service". */
  label: string;
  /** The choice now, or null for all. */
  value: string | null;
  /** Names to suggest, as the server sent them. */
  options: string[];
  /** Called with the new choice, or null for all, once the person presses Enter or leaves the box. */
  onChange: (value: string | null) => void;
}

/** A chip with a box for one name, which the chart is then read for; empty means all. */
function ChoiceBox({ label, value, options, onChange }: ChoiceBoxProps) {
  const [draft, setDraft] = useState(value ?? "");
  const list = `mx-${label.toLowerCase()}-options`;

  function commit() {
    const next = draft.trim() || null;

    if (next !== value) {
      onChange(next);
    }
  }

  return (
    <label className={value ? "cn-filter on mx-choice" : "cn-filter mx-choice"}>
      <span>{label}:</span>
      <input
        aria-label={label}
        list={list}
        placeholder="All"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit();
          }
        }}
      />
      <datalist id={list}>
        {options.map((option) => (
          <option key={option} value={option} />
        ))}
      </datalist>
      {value && (
        <button
          type="button"
          aria-label={`Every ${label.toLowerCase()}`}
          onClick={() => {
            setDraft("");
            onChange(null);
          }}
        >
          <ConsoleIcon name="close" size={12} />
        </button>
      )}
    </label>
  );
}
