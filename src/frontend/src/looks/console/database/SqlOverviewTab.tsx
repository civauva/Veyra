import { Link, useSearchParams } from "react-router";
import { usePageParams } from "../../../ui/embedded";

import { AssistantMark, AssistantPartHead } from "../../../assistant";
import { alertTitle } from "../../../alerts/ruleWords";
import { levelTone } from "../../../alerts/alertLevels";
import type { AlertListItem, BackupType, ServerArea, ServerBackups, ServerOverview } from "../../../api/types";
import { formatBytes } from "../../../home/homeFormat";
import { databaseDetailId } from "../../../metrics/database/drill";
import { areaHref, liveAtHref, waitsHref } from "../../../metrics/database/leads";
import { formatAmount } from "../../../metrics/metricFormat";
import { MiniLine } from "../../../resources/MiniLine";
import { HelpTip } from "../../../ui/HelpTip";
import { DataTable, DayGrid, RankedBars, TimeChart, type TableColumn } from "../../../ui/instruments";
import { backupGridDays, utcDay } from "./backupDays";
import { CardGo, CardTitle, Change, growthWords, seriesOver, SqlFigure, timeWords, waitClock } from "./sqlParts";

/** Props for {@link SqlOverviewTab}. */
export interface SqlOverviewTabProps {
  /** The overview read. */
  overview: ServerOverview;
  /** The backups of the range, or null while they are read. */
  backups: ServerBackups | null;
  /** The server's open alerts, or null while they are read. */
  alerts: AlertListItem[] | null;
}

/** The names of the core counters, as reference screenshot 1 words them. */
const counterNames: Record<ServerOverview["counters"][number]["name"], string> = {
  batchRequests: "Batch requests / s",
  compilations: "Compilations / s",
  pageLife: "Page life expectancy",
  waits: "Wait time / s",
};

/** Whether a rise of a counter is bad: more compilations and waits are, more batches and page life are not. */
const counterUpIsBad: Record<ServerOverview["counters"][number]["name"], boolean> = {
  batchRequests: false,
  compilations: true,
  pageLife: false,
  waits: true,
};

/** The area that explains each counter: statements for batches and compilations, the server for memory, waits. */
const counterAreas: Record<ServerOverview["counters"][number]["name"], string> = {
  batchRequests: "queries",
  compilations: "queries",
  pageLife: "server",
  waits: "waits",
};

/** The areas of coverage in words. */
const areaNames: Record<ServerArea, string> = {
  activity: "Activity",
  waits: "Waits",
  queries: "Queries",
  storage: "Storage",
  backups: "Backups",
  jobs: "Jobs",
  events: "Events",
  configuration: "Configuration",
  availability: "Availability",
};

/** The area of the screen that shows each monitoring area's data, where a coverage chip leads. */
const coverageAreas: Record<ServerArea, string> = {
  activity: "live",
  waits: "waits",
  queries: "queries",
  storage: "storage",
  backups: "backups",
  jobs: "jobs",
  events: "events",
  configuration: "server",
  availability: "server",
};

/** Builds the address of one of the server's areas, keeping the range. */
type AreaLink = (area: string, extra?: { query?: Record<string, string>; hash?: string }) => string;

/**
 * A SQL Server at a glance (VEY-75, reference screenshots 1 and 8): the figures with their change, the instance's
 * performance, the core counters and I/O, the top waits, and a panel each for backups, blocking, and storage, then the
 * databases and what is monitored. Every number comes from the server (ADR 0025). Every figure, bar, day, row, and
 * moment leads to what it sums up (ADR 0058), keeping the range.
 */
export function SqlOverviewTab({ overview, backups, alerts }: SqlOverviewTabProps) {
  const { engine = "", server = "" } = usePageParams();
  const [params] = useSearchParams();
  const area: AreaLink = (name, extra) => areaHref(engine, server, name, params, extra);
  const { figures, machine } = overview;
  const memoryShare =
    figures.sqlMemory.value !== null && machine.memoryBytes ? figures.sqlMemory.value / machine.memoryBytes : null;
  const free = figures.volumeFree.value;

  return (
    <>
      <AssistantPartHead part="figures" />
      <section className="sq-figures" aria-label="Figures" data-assistant-part="figures">
        <SqlFigure
          assistant="cpu"
          icon="cpu"
          label="Instance CPU"
          href={area("live")}
          value={figures.cpu.value === null ? "—" : `${Math.round(figures.cpu.value * 100)}%`}
          detail={<Change change={figures.cpu.change} upIsBad points short />}
          line={figures.cpu.line}
          help="The share of the machine's CPU that SQL Server used, now and over the range, against the period before."
        />
        <SqlFigure
          assistant="memory"
          advanced
          icon="memory"
          label="SQL memory"
          href={area("server")}
          value={
            <>
              {formatAmount(figures.sqlMemory.value)}
              {machine.memoryBytes ? <small> / {formatBytes(machine.memoryBytes)}</small> : null}
            </>
          }
          detail={memoryShare === null ? undefined : `${(memoryShare * 100).toFixed(1)}% of the machine`}
          line={figures.sqlMemory.line}
          help="The memory SQL Server holds, against the machine's physical memory. SQL Server keeps what it takes, so a high share is normal; a falling page life says it is short. Server shows memory against its target."
        />
        <SqlFigure
          assistant="sessions"
          advanced
          icon="users"
          label="Active sessions"
          href={area("live")}
          value={figures.sessions.value === null ? "—" : Math.round(figures.sessions.value).toLocaleString("en")}
          detail={<Change change={figures.sessions.change} upIsBad={false} short />}
          line={figures.sessions.line}
          help="User connections to the instance, against the period before."
        />
        <SqlFigure
          assistant="blocked"
          icon="lock"
          label="Blocked sessions"
          href={area("blocking")}
          value={figures.blocked.value === null ? "—" : Math.round(figures.blocked.value)}
          detail={`${overview.blocking.chains.length} ${overview.blocking.chains.length === 1 ? "chain" : "chains"} now`}
          line={figures.blocked.line}
          tone={(figures.blocked.value ?? 0) > 0 ? "warn" : undefined}
          help="Sessions waiting for a lock another session holds. Blocking opens the chains and the statement at their head."
        />
        <SqlFigure
          assistant="size"
          advanced
          icon="database"
          label="Database size"
          href={area("storage")}
          value={formatAmount(figures.size.value)}
          detail={`${growthWords(overview.storage.growth24hBytes, formatBytes)} in 24 h`}
          line={figures.size.line}
          help="Data and log files of every database together, and how much they grew in the last 24 hours."
        />
        <SqlFigure
          assistant="full-backup"
          icon="archive"
          label="Last full backup"
          href={area("backups")}
          value={timeWords(figures.lastFullBackupSeconds.value)}
          detail="the oldest of the databases"
          help="How long ago the database with the oldest full backup had its last one. Backups shows each database against the policy."
        />
        <SqlFigure
          assistant="batches"
          advanced
          icon="activity"
          label="Batch requests"
          href={area("queries")}
          value={
            <>
              {figures.batchRequests.value === null
                ? "—"
                : Math.round(figures.batchRequests.value).toLocaleString("en")}
              <small>/s</small>
            </>
          }
          detail={<Change change={figures.batchRequests.change} upIsBad={false} short />}
          line={figures.batchRequests.line}
          help="Statement batches the instance ran per second: how busy it is, against the period before."
        />
        <SqlFigure
          assistant="volume"
          icon="disk"
          label={`Volume ${figures.volumeFree.volume ?? ""} free`.replace("  ", " ")}
          href={area("storage")}
          value={free === null ? "—" : `${Math.round(free * 100)}%`}
          detail={fullIn(overview, figures.volumeFree.volume)}
          line={figures.volumeFree.line}
          tone={free === null ? undefined : free < 0.15 ? "bad" : free < 0.25 ? "warn" : undefined}
          help="The free share of the fullest volume that holds database files, and when it fills at the pace of the last days."
        />
      </section>

      <div className="sq-row sq-row-main">
        <section data-panel className="cn-card" aria-labelledby="sq-performance" data-assistant-part="performance">
          <header>
            <AssistantMark part="performance" />
            <CardTitle id="sq-performance" icon="activity" title="Performance" subtitle="CPU, memory & waits" />
            <HelpTip label="Instance performance">
              SQL Server&apos;s share of the CPU and of the machine&apos;s memory over the range, and the time sessions
              spent waiting each second, idle waits left out. A moment opens Live as it was then.
            </HelpTip>
          </header>
          <div className="sq-chart">
            <TimeChart
              title="CPU and memory"
              marksPanel={overview.performance.waitMsPerSecond.every((value) => value === null)}
              format={(value) => `${Math.round(value * 100)}%`}
              max={1}
              height={200}
              tallest={360}
              series={[
                seriesOver(
                  "CPU (instance)",
                  "var(--accent)",
                  overview.performance.cpu,
                  { from: overview.from, to: overview.to, starts: overview.performance.starts },
                  true,
                ),
                seriesOver("Memory (SQL)", "var(--info-fg)", overview.performance.sqlMemoryRatio, {
                  from: overview.from,
                  to: overview.to,
                  starts: overview.performance.starts,
                }),
              ]}
              moment={(moment) => ({
                href: liveAtHref(engine, server, moment.at, params),
                says: "Click to see the sessions at that moment",
              })}
            />
            <Link className="sq-waitline" to={area("waits")}>
              <span>Wait time per second</span>
              <MiniLine values={overview.performance.waitMsPerSecond} tone="bad" className="sq-waitline-line" />
              <b>{lastOf(overview.performance.waitMsPerSecond)}</b>
            </Link>
          </div>
        </section>
        <section data-panel className="cn-card advanced-only" aria-labelledby="sq-counters">
          <header>
            <h2 id="sq-counters">Core counters</h2>
            <HelpTip label="Core counters">
              Averages over the range against the period before. Compilations rise when plans are not reused; page life
              falls when memory is short; waits say how long sessions stood still. Each opens the area that explains it.
            </HelpTip>
            <span className="cn-meta">vs the period before</span>
          </header>
          <dl className="sq-counters">
            {overview.counters.map((counter) => (
              <div key={counter.name}>
                <dt>
                  <Link to={area(counterAreas[counter.name])}>{counterNames[counter.name]}</Link>
                </dt>
                <dd>
                  <b>{counterValue(counter)}</b>
                  <Change change={counter.change} upIsBad={counterUpIsBad[counter.name]} />
                </dd>
              </div>
            ))}
          </dl>
          <div className="sq-io">
            <div>
              <small>I/O reads</small>
              <b>{formatAmount(overview.io.readBytesPerSecond, true)}</b>
              <MiniLine values={overview.io.readLine} tone="ok" className="sq-io-line" />
            </div>
            <div>
              <small>I/O writes</small>
              <b>{formatAmount(overview.io.writeBytesPerSecond, true)}</b>
              <MiniLine values={overview.io.writeLine} tone="ok" className="sq-io-line" />
            </div>
          </div>
        </section>
      </div>

      <div className="sq-row sq-row-four">
        <Waits overview={overview} area={area} />
        <BackupsPanel backups={backups} area={area} />
        <BlockingPanel overview={overview} area={area} />
        <StoragePanel overview={overview} area={area} />
      </div>

      <div className="sq-row sq-row-main">
        <Inventory overview={overview} area={area} />
        <CoverageAndAlerts overview={overview} alerts={alerts} area={area} />
      </div>
    </>
  );
}

/** A counter's value in its unit. */
function counterValue(counter: ServerOverview["counters"][number]): string {
  if (counter.value === null) {
    return "—";
  }

  if (counter.name === "pageLife") {
    return `${Math.round(counter.value).toLocaleString("en")} s`;
  }

  if (counter.name === "waits") {
    return `${Math.round(counter.value).toLocaleString("en")} ms`;
  }

  return Math.round(counter.value).toLocaleString("en");
}

/** The latest value of a line in milliseconds. */
function lastOf(values: (number | null)[]): string {
  const last = values.filter((value): value is number => value !== null).at(-1);

  return last === undefined ? "—" : `${Math.round(last)} ms`;
}

/** When a volume fills, in words. */
function fullIn(overview: ServerOverview, name: string | null): string {
  const volume = overview.storage.volumes.find((one) => one.name === name);

  if (!volume || volume.daysUntilFull === null) {
    return "not filling";
  }

  return `full in ~${timeWords(volume.daysUntilFull * 86_400)}`;
}

/** Props of the overview's cards. */
interface CardProps {
  /** Builds the address of one of the server's areas, keeping the range. */
  area: AreaLink;
}

/**
 * The top wait types as ranked bars, the largest first as the server ranked them. A wait type opens the Waits area with
 * that type picked over the overview's window; "Other" opens the area as it is.
 */
function Waits({ overview, area }: CardProps & { overview: ServerOverview }) {
  const { engine = "", server = "" } = usePageParams();
  const [params] = useSearchParams();
  const types = overview.waits.types;

  return (
    <section data-panel className="cn-card advanced-only" aria-labelledby="sq-waits">
      <header>
        <CardTitle id="sq-waits" icon="clock" title="Waits" subtitle="Where the time goes" />
        <HelpTip label="Top wait types">
          What sessions waited for over the range, the longest first, idle waits left out. Locks mean blocking,
          PAGEIOLATCH means reading from disk, CXPACKET means parallel plans. A wait type opens it in Waits.
        </HelpTip>
        <CardGo name="Waits" to={area("waits")} />
      </header>
      {types.length === 0 ? (
        <p className="cn-empty" data-panel-empty>
          Nothing waited in the range.
        </p>
      ) : (
        <div className="sq-pad">
          <p className="sq-muted sq-small">{timeWords(overview.waits.totalSeconds)} waited in the range</p>
          <RankedBars
            title="Top wait types"
            items={types.map((one) => ({
              key: one.type,
              label: one.type,
              detail: `${one.category ?? "the rest"} · ${Math.round(one.share * 100)}% of the time`,
              value: one.seconds,
            }))}
            format={timeWords}
            bar={(item) =>
              // "Other" is every smaller wait together, not a wait type of SQL Server's.
              item.key === "Other" && types.find((one) => one.type === item.key)?.category === null
                ? { href: area("waits"), says: "Click to open Waits" }
                : {
                    href: waitsHref(engine, server, params, {
                      from: overview.from,
                      to: overview.to,
                      types: [item.key],
                    }),
                    says: "Click to see this wait over time",
                  }
            }
          />
        </div>
      )}
      <footer>
        <span>Idle waits are left out on the server</span>
        <Link className="link-button" to={area("waits")}>
          Waits →
        </Link>
      </footer>
    </section>
  );
}

/** One backup type's newest backup, a row of the Backups card. */
interface NewestBackup {
  /** The type. */
  type: BackupType;
  /** The type in words. */
  name: string;
  /** Its newest backup in the range, or undefined when none ran. */
  newest: ServerBackups["backups"][number] | undefined;
}

/** The newest backup of each type, the overdue databases, and the last 7 days. */
function BackupsPanel({ backups, area }: CardProps & { backups: ServerBackups | null }) {
  const types: [BackupType, string][] = [
    ["full", "Full"],
    ["differential", "Differential"],
    ["log", "Log"],
  ];
  const overdue = backups?.freshness.filter((one) => one.state === "critical" || one.state === "warning").length ?? 0;
  const columns: TableColumn<NewestBackup>[] = [
    { key: "type", title: "Type", cell: (row) => row.name },
    { key: "newest", title: "Newest", cell: (row) => (row.newest ? row.newest.database : "none in the range") },
    {
      key: "age",
      title: "Age",
      align: "end",
      cell: (row) =>
        row.newest && backups ? timeWords((Date.parse(backups.to) - Date.parse(row.newest.finishedAt)) / 1000) : "—",
    },
  ];

  return (
    // The other areas' summaries are Advanced: Simple's strip already says how each is (ADR 0058).
    <section data-panel className="cn-card advanced-only" aria-labelledby="sq-backups">
      <header>
        <CardTitle id="sq-backups" icon="archive" title="Backups" subtitle="History & status" />
        <HelpTip label="Backups">
          The newest backup of each type in the range, and the last 7 days: how many backups ran each day, red or amber
          when a database is late. A database is overdue when its backups are older than the backup alert rules allow. A
          day lists its backups in Backups.
        </HelpTip>
        <CardGo name="Backups" to={area("backups")} />
      </header>
      {!backups ? (
        <p className="cn-empty">Reading the backup history…</p>
      ) : backups.selfManaged ? (
        <p className="cn-empty" data-panel-empty>
          This platform backs up its databases by itself, so there is no backup history to read.
        </p>
      ) : (
        <>
          <div className={overdue > 0 ? "sq-banner warn" : "sq-banner ok"}>
            <b>
              {overdue > 0
                ? `${overdue} ${overdue === 1 ? "database" : "databases"} overdue`
                : "Every database is backed up"}
            </b>
            <small>{backups.backups.length.toLocaleString("en")} backups in the range</small>
          </div>
          <DataTable
            label="Newest backup of each type"
            columns={columns}
            rows={types.map(([type, name]) => ({
              type,
              name,
              newest: backups.backups.find((one) => one.type === type),
            }))}
            rowKey={(row) => row.type}
            row={(row) =>
              row.newest
                ? {
                    href: area("backups", { query: { day: utcDay(row.newest.finishedAt) } }),
                    says: "Click to list that day's backups",
                  }
                : null
            }
            sort={null}
          />
          <div className="sq-pad">
            <DayGrid
              title="Backups per day"
              days={backupGridDays(backups)}
              day={(day) => ({
                href: area("backups", { query: { day: day.date } }),
                says: "Click to list that day's backups",
              })}
            />
          </div>
        </>
      )}
      <footer>
        <span>The last 7 days</span>
        <Link className="link-button" to={area("backups")}>
          Backups →
        </Link>
      </footer>
    </section>
  );
}

/** The blocking chains now and blocked sessions over the range. */
function BlockingPanel({ overview, area }: CardProps & { overview: ServerOverview }) {
  const chains = overview.blocking.chains;
  const blocked = chains.reduce((sum, chain) => sum + chain.blockedCount, 0);
  const columns: TableColumn<(typeof chains)[number]>[] = [
    { key: "session", title: "Session", cell: (chain) => chain.headSessionId },
    { key: "wait", title: "Wait type", cell: (chain) => <span className="mono">{chain.waitType ?? "—"}</span> },
    { key: "blocks", title: "Blocks", align: "end", cell: (chain) => chain.blockedCount },
    {
      key: "for",
      title: "For",
      align: "end",
      cell: (chain) => <span className="mono">{waitClock(chain.waitSeconds)}</span>,
    },
  ];

  return (
    <section data-panel className="cn-card advanced-only" aria-labelledby="sq-blocking">
      <header>
        <CardTitle id="sq-blocking" icon="lock" title="Blocking" subtitle="Sessions & locks" />
        <HelpTip label="Blocking">
          Sessions at the head of a blocking chain in the latest live read, and how many sessions were blocked over the
          range. A session opens its tree in Blocking.
        </HelpTip>
        <CardGo name="Blocking" to={area("blocking")} />
      </header>
      <div className={chains.length > 0 ? "sq-banner bad" : "sq-banner ok"}>
        <b>
          {chains.length > 0
            ? `${chains.length} blocking ${chains.length === 1 ? "session" : "sessions"}`
            : "Nothing is blocked"}
        </b>
        <small>{chains.length > 0 ? `${blocked} sessions are blocked now` : "in the latest live read"}</small>
      </div>
      {chains.length > 0 && (
        <DataTable
          label="Head blockers"
          columns={columns}
          rows={chains.slice(0, 4)}
          rowKey={(chain) => String(chain.headSessionId)}
          row={(chain) => ({
            href: area("blocking", { query: { chain: String(chain.headSessionId) } }),
            says: "Click to see its tree and statement",
          })}
          sort={null}
        />
      )}
      <Link className="sq-subline" to={area("blocking")}>
        <span>Blocked sessions over the range</span>
        <MiniLine values={overview.blocking.blockedLine} tone="bad" className="sq-blocked-line" />
      </Link>
      <footer>
        <span>{overview.blocking.deadlocks} deadlocks in the range</span>
        <Link className="link-button" to={area("blocking")}>
          Blocking →
        </Link>
      </footer>
    </section>
  );
}

/** Total size, the fullest volume, and the largest databases with their growth. */
function StoragePanel({ overview, area }: CardProps & { overview: ServerOverview }) {
  const storage = overview.storage;
  const fullest = [...storage.volumes].sort((a, b) => a.freeRatio - b.freeRatio)[0];

  return (
    <section data-panel className="cn-card advanced-only" aria-labelledby="sq-storage">
      <header>
        <CardTitle id="sq-storage" icon="disk" title="Storage" subtitle="Size & growth" />
        <HelpTip label="Storage">
          All databases together and their growth in 24 hours, the fullest volume, and the largest databases with what
          they grew. A database opens its files and settings in Storage.
        </HelpTip>
        <CardGo name="Storage" to={area("storage")} />
      </header>
      <div className="sq-minis">
        <div>
          <small>Database size</small>
          <b>{formatAmount(storage.totalBytes)}</b>
          <span className="sq-muted">{growthWords(storage.growth24hBytes, formatBytes)} in 24 h</span>
        </div>
        {fullest && (
          <div className={fullest.freeRatio < 0.15 ? "bad" : undefined}>
            <small>Volume {fullest.name} free</small>
            <b>{Math.round(fullest.freeRatio * 100)}%</b>
            <span className="sq-muted">{formatBytes(fullest.freeBytes)} free</span>
          </div>
        )}
      </div>
      <div className="sq-pad">
        <RankedBars
          title="Largest databases"
          items={storage.largest.slice(0, 5).map((one) => ({
            key: one.database,
            label: one.database,
            detail: `${growthWords(one.growth24hBytes, formatBytes)} in 24 h`,
            value: one.bytes,
          }))}
          format={formatBytes}
          bar={(item) => ({
            href: area("storage", { hash: databaseDetailId(item.key) }),
            says: "Click to see its files and settings",
          })}
        />
      </div>
      <footer>
        <span>Growth over 24 h</span>
        <Link className="link-button" to={area("storage")}>
          Storage →
        </Link>
      </footer>
    </section>
  );
}

/** Each database with its files, growth, recovery model, and state. */
function Inventory({ overview, area }: CardProps & { overview: ServerOverview }) {
  const columns: TableColumn<ServerOverview["inventory"][number]>[] = [
    { key: "database", title: "Database", cell: (one) => one.database },
    { key: "data", title: "Data", align: "end", cell: (one) => formatAmount(one.dataBytes) },
    { key: "log", title: "Log", align: "end", priority: 2, cell: (one) => formatAmount(one.logBytes) },
    {
      key: "growth",
      title: "Growth / day",
      align: "end",
      priority: 2,
      cell: (one) => growthWords(one.growthPerDayBytes, formatBytes),
    },
    { key: "recovery", title: "Recovery", priority: 3, cell: (one) => one.recoveryModel ?? "—" },
    {
      key: "state",
      title: "State",
      cell: (one) => (
        <span className={one.state === null || one.state.toLowerCase() === "online" ? "cn-pill ok" : "cn-pill warn"}>
          {one.state ?? "Unknown"}
        </span>
      ),
    },
  ];

  return (
    <section data-panel className="cn-card advanced-only" aria-labelledby="sq-inventory">
      <header>
        <h2 id="sq-inventory">Database inventory</h2>
        <HelpTip label="Database inventory">
          Every database with its data and log files, how much it grows a day, its recovery model, and its state. The
          server leaves its own databases out unless System is on. A database opens its files and settings in Storage.
        </HelpTip>
        <span className="cn-meta">{overview.inventory.length} databases</span>
      </header>
      <DataTable
        label="Databases"
        columns={columns}
        rows={overview.inventory}
        rowKey={(one) => one.database}
        row={(one) => ({
          href: area("storage", { hash: databaseDetailId(one.database) }),
          says: "Click to see its files and settings",
        })}
        sort={null}
      />
    </section>
  );
}

/** The server's open alerts, and which monitoring areas deliver data. */
function CoverageAndAlerts({
  overview,
  alerts,
  area,
}: CardProps & { overview: ServerOverview; alerts: AlertListItem[] | null }) {
  return (
    <section data-panel className="cn-card advanced-only" aria-labelledby="sq-coverage">
      <header>
        <h2 id="sq-coverage">Alerts and coverage</h2>
        <HelpTip label="Alerts and coverage">
          The server&apos;s open alerts, and each monitoring area with whether its data arrives. An area that is silent
          names the permission its login lacks, when that is the reason. An alert opens what it means and how to fix it;
          an area opens its part of the screen.
        </HelpTip>
        <span className="cn-meta">{alerts === null ? "…" : `${alerts.length} open`}</span>
      </header>
      <div className="sq-pad">
        {alerts !== null && alerts.length === 0 && <p className="sq-muted">No alert is open.</p>}
        <ul className="sq-alerts">
          {(alerts ?? []).slice(0, 4).map((alert) => (
            <li key={alert.id}>
              <Link to={`/alerts/${encodeURIComponent(alert.id)}`}>
                {alertTitle(alert.rule, alert.block, alert.value, false)}
              </Link>
              <span className={`cn-pill ${levelTone(alert.severity)}`}>{alert.severity}</span>
            </li>
          ))}
        </ul>
        <h3 className="cn-section">Monitoring coverage</h3>
        <ul className="sq-coverage">
          {overview.coverage.map((one) => (
            <li
              key={one.area}
              className={one.delivering ? "on" : "off"}
              title={one.missingPermission ? `Needs ${one.missingPermission}` : undefined}
            >
              <Link to={area(coverageAreas[one.area])}>
                <span aria-hidden="true">{one.delivering ? "●" : "○"}</span> {areaNames[one.area]}
                <span className="visually-hidden">{one.delivering ? " delivers data" : " sends nothing"}</span>
              </Link>
            </li>
          ))}
        </ul>
        {overview.coverage
          .filter((one) => !one.delivering && one.missingPermission)
          .map((one) => (
            <p key={one.area} className="sq-muted sq-small">
              {areaNames[one.area]}: the login needs {one.missingPermission}.
            </p>
          ))}
      </div>
    </section>
  );
}
