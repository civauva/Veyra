import { useEffect, useRef } from "react";

import { useShell } from "../app/shellContext";
import { useLocation, useNavigate, useSearchParams } from "react-router";

import { OwnPageOnly, PageRoot, usePageParams } from "../ui/embedded";

import { api } from "../api/client";
import type { AlertListItem, BlockHealth, DatabaseMetrics, DatabasePart, HiddenRows } from "../api/types";
import { engineName } from "../alerts/ruleWords";
import { ScreenBar } from "../ui/ScreenBar";
import { DataTable, TimeChart, type Lead, type TableColumn } from "../ui/instruments";
import { pulseOnce } from "../ui/useHashPulse";
import { useViewMode } from "../ui/ViewToggle";
import { HiddenPanels, PanelsToggle, useEmptyPanels } from "../session/EmptyPanels";
import { BlockPage } from "./BlockPage";
import { formatAgo, formatAmount, formatRate, formatSeconds, formatSpan } from "./metricFormat";
import { parentCrumbs, rangeOf, rangeWords, withRange } from "./metricRange";
import { RangePicker } from "./RangePicker";
import { useMetricData } from "./useMetricData";
import { LiveTab } from "./database/LiveTab";
import { QueriesTab } from "./database/QueriesTab";
import { BlockingTab } from "./database/BlockingTab";
import { StorageTab } from "./database/StorageTab";
import { IndexesSection } from "./database/IndexesSection";
import { ServerTab, WaitTypes } from "./database/ServerTab";
import { JobsTab } from "./database/JobsTab";
import { EventsTab } from "./database/EventsTab";
import { blindingGaps, PermissionNotice } from "./database/PermissionNotice";
import { usePermissions } from "./database/usePermissions";
import { platformNote, tabsLeftOut } from "./database/platforms";
import { isPostgres } from "./database/postgres";
import { PostgresDatabases, PostgresOverview } from "./database/PostgresTabs";
import { PanelHead } from "./database/helpNames";
import type { AreaId } from "./database/areas";
import { databaseDetailId, databaseRowId } from "./database/drill";
import { FigureTile } from "./database/FigureTile";
import { HashTarget, partHref } from "./database/HashTarget";
import { areaHref, areaOfTab, liveAtHref, movedTabAddress, serverPath } from "./database/leads";
import { seriesOf } from "./database/series";
import { OverviewTab } from "./database/OverviewTab";
import { ServerSwitcher } from "./database/ServerSwitcher";
import { tabsOf, usesRange } from "./database/tabs";
import { useAreaStates } from "./database/useAreaStates";
import { useOpenAlerts } from "./database/useOpenAlerts";
import { ServerAlerts, SystemHidden, SystemTag, SystemToggle, useSystemShown } from "./database/SystemFilter";
import { useWatchMachine } from "./database/useWatchMachine";
import { WaitsArea } from "./database/WaitsArea";
import { WatchMachine } from "./database/WatchMachine";
import { SilentBanner } from "../alerts/SilentBanner";
import { DependenciesPanel } from "../topology/DependenciesPanel";
import { alertState } from "../things/heroState";
import { ThingHero, type HeroFact } from "../things/ThingHero";
import { adviceArea } from "../things/ThingParts";
import { useThingSummary } from "../things/useThingSummary";
import { ThingAdvice } from "../advice/ThingAdvice";
import "./database/live.css";
import "./database/screen.css";
import "./metrics.css";

/** A backup older than this many hours reads as late, as the backup-age rule's default warning. */
const lateBackupHours = 26;

/**
 * One database server over the chosen range (ADR 0018). It opens on its Overview, each area as weather from the
 * server's open alerts, which leads to the area's tab (VEY-62). Simple shows how it is, the numbers that say whether it
 * is fine, its databases with their size and last backup, its SQL Agent jobs, and the queries running long now;
 * Advanced adds page life, the waits, the server over time, growth, I/O latency, and the top queries (VEY-37).
 * A PostgreSQL server has its own Overview and Databases tabs instead (VEY-33). Reached from its card on the Metrics
 * overview, from its alerts, and from any other server through the switcher in the screen's bar.
 */
export function DatabaseScreen() {
  const { trailParents, status } = useShell();
  const { engine = "", server = "", area } = usePageParams();
  const [params, setParams] = useSearchParams();
  const range = rangeOf(params);
  const [mode, setMode] = useViewMode();
  const advanced = mode === "advanced";
  // Panels with nothing in the range are hidden unless the person shows them all (ADR 0054).
  const { panels } = useEmptyPanels();
  const page = useRef<HTMLElement>(null);
  const postgres = isPostgres(engine);
  // Admins may watch a SQL Server's machine in one click, through the agent already on it (VEY-107).
  const machine = useWatchMachine(postgres ? "" : server);
  const permissions = usePermissions(engine, server, postgres);
  const leftOut = tabsLeftOut(permissions?.platform);
  // A tab is the address's area (ADR 0058), as in Console. Storage, Console's name for the area that holds each
  // database's details, is the Databases tab here, so its links open here too. Links older than areas name a tab as
  // `?tab=`, read until the address moves to the area's own.
  const asked = params.get("tab") ?? (area === "storage" ? "databases" : area);
  // The Advice tab shows when the server has advice, or while it is open (ADR 0067).
  const summary = useThingSummary("database", `${engine} ${server}`, null, status.snapshot?.counts);
  const adviceCount = summary?.areas.find((one) => one.area === adviceArea.id)?.alerts ?? 0;
  const tabs = [
    ...tabsOf(engine).filter((one) => postgres || !leftOut?.tabs.includes(one.id)),
    ...(adviceCount > 0 || asked === adviceArea.id ? [adviceArea] : []),
  ];
  const first = tabs[0]?.id ?? "overview";
  const navigate = useNavigate();
  const { hash } = useLocation();
  const moved = movedTabAddress(engine, server, area, params, hash, (one) => tabs.some((known) => known.id === one));
  const tab = tabs.find((one) => one.id === asked)?.id ?? first;
  const note = platformNote(permissions?.platform, tab);
  const [systemShown] = useSystemShown();
  // The server leaves out its own databases, jobs, statements, and tables unless System is on (VEY-66). One read feeds
  // the tiles and every chart, so it keeps the server's 180 steps: that is the most a chart asks for at any desktop
  // width (ADR 0058, stepBounds), and measuring a chart before the read would cost a second read.
  const { data, notFound, error } = useMetricData(
    `database-${engine}-${server}-${range}`,
    (signal) => api.databaseMetrics(engine, server, range, systemShown, signal),
    { choices: String(systemShown) },
  );
  const blind = blindingGaps(permissions, tab).length > 0;
  // Read once for the banner, the overview, and the switcher, so they never disagree (VEY-62).
  const { alerts } = useOpenAlerts("database", `${engine} ${server}`);
  const health = healthFrom(alerts);
  const areaStates = useAreaStates(
    `${engine} ${server}`,
    tabs.filter((one) => one.id !== "overview" && one.id !== adviceArea.id).map((one) => one.id as AreaId),
    postgres || tab !== "overview",
  );

  useEffect(() => {
    if (moved) {
      void navigate(moved, { replace: true });
    }
  }, [moved, navigate]);

  /**
   * Opens a tab at its own address, keeping the query, so Back returns through the tabs and a shared link opens the
   * same one.
   */
  function open(next: string) {
    const kept = new URLSearchParams(params);

    kept.delete("tab");

    const query = kept.toString();

    void navigate(
      `${serverPath(engine, server, next === first ? undefined : areaOfTab(next))}${query ? `?${query}` : ""}`,
    );
  }

  function go(next: Record<string, string | null>) {
    setParams(
      (current) => {
        const params = new URLSearchParams(current);
        Object.entries(next).forEach(([key, value]) => (value === null ? params.delete(key) : params.set(key, value)));

        return params;
      },
      { replace: true },
    );
  }

  return (
    <PageRoot ref={page} className="metrics" data-view={mode} data-panels={panels}>
      <ScreenBar
        trail={[
          ...parentCrumbs(trailParents?.database, range, "Database servers", "metrics-databases"),
          {
            label: (
              <ServerSwitcher
                engine={engine}
                server={server}
                health={health}
                tab={tab}
                range={range}
                card={data?.card ?? null}
              />
            ),
          },
        ]}
        view
      >
        {usesRange(tab) && (
          <RangePicker
            value={range}
            onChange={(next) => setParams((current) => withRange(current, next), { replace: true })}
          />
        )}
        <SystemToggle />
        <PanelsToggle />
      </ScreenBar>
      <ServerAlerts.Provider value={alerts}>
        <BlockPage
          kind="database"
          name={`${engine} ${server}`}
          alerts={alerts}
          head={
            <OwnPageOnly>
              {/* The header every kind wears (VEY-192). */}
              <ThingHero
                kind="database"
                name={server}
                state={alertState(alerts, server)}
                pin={`database::${engine} ${server}`}
                facts={serverFacts(engine, data)}
                actions={[
                  { label: "Monitoring settings", icon: "settings", to: "/settings?section=Databases", inEdit: true },
                ]}
              />
              <nav className="database-tabs" aria-label="Server views">
                {tabs.map((one) => (
                  <button
                    key={one.id}
                    type="button"
                    aria-current={one.id === tab ? "page" : undefined}
                    onClick={() => open(one.id)}
                  >
                    {one.label}
                    {one.id === adviceArea.id && adviceCount > 0 && (
                      <>
                        <span className="database-tab-count" aria-hidden="true">
                          {adviceCount}
                        </span>
                        <span className="visually-hidden">{`, ${adviceCount} recommendations`}</span>
                      </>
                    )}
                  </button>
                ))}
              </nav>
            </OwnPageOnly>
          }
        >
          {error && (
            <p className="metrics-error" role="alert">
              {data ? `Could not refresh: ${error}.` : `The server could not be loaded: ${error}`}
            </p>
          )}
          {leftOut && <p className="metrics-empty">{leftOut.reason}</p>}
          {note && <p className="metrics-empty">{note}</p>}
          <WatchMachine state={machine} />
          <SilentBanner alerts={alerts} />
          <PermissionNotice permissions={permissions} tab={tab} server={server} />
          {!postgres && tab === "overview" && (
            <OverviewTab database={data} states={areaStates} range={range} onOpen={open} />
          )}
          {tab === "live" && (
            <LiveTab
              engine={engine}
              server={server}
              at={params.get("at")}
              advanced={advanced}
              onNow={() => go({ at: null })}
              onAdvanced={() => setMode("advanced")}
            />
          )}
          {tab === "queries" && <QueriesTab engine={engine} server={server} range={range} advanced={advanced} />}
          {tab === "blocking" && <BlockingTab engine={engine} server={server} range={range} advanced={advanced} />}
          {tab === "jobs" && <JobsTab engine={engine} server={server} advanced={advanced} blind={blind} />}
          {tab === "events" && <EventsTab engine={engine} server={server} range={range} advanced={advanced} />}
          {tab === "server" && (
            <ServerTab engine={engine} server={server} range={range} advanced={advanced} blind={blind} />
          )}
          {tab !== "live" && notFound && (
            <p className="metrics-empty">
              {server} sent no metrics {rangeWords(range, "within")}.
            </p>
          )}
          {data && postgres && tab === "overview" && (
            <PostgresOverview engine={engine} server={server} database={data} advanced={advanced} />
          )}
          {data && postgres && tab === "databases" && (
            <PostgresDatabases engine={engine} server={server} database={data} advanced={advanced} />
          )}
          {/* Simple's Waits is the area's card in words; the figures, the sessions, and each wait type are Advanced. */}
          {data && advanced && tab === "waits" && (
            <Numbers engine={engine} server={server} database={data} advanced={advanced} />
          )}
          {!postgres && tab === "waits" && (
            <WaitsArea engine={engine} server={server} range={range} advanced={advanced} />
          )}
          {data && !postgres && ((advanced && tab === "waits") || tab === "databases") && (
            <div className="metric-panels">
              {advanced && tab === "waits" && <Activity engine={engine} server={server} database={data} />}
              {advanced && tab === "waits" && (
                <WaitTypes engine={engine} server={server} range={range} advanced={advanced} />
              )}
              {tab === "databases" && (
                <Databases databases={data.databases} hidden={data.hiddenDatabases} advanced={advanced} />
              )}
              {tab === "databases" && (
                <StorageTab engine={engine} server={server} advanced={advanced} blind={blind} listed />
              )}
              {tab === "databases" && (
                <IndexesSection engine={engine} server={server} advanced={advanced} blind={blind} />
              )}
            </div>
          )}
          {/* What could be better on the server, from the Advice list (ADR 0067). */}
          {tab === adviceArea.id && <ThingAdvice thing={`database::${engine} ${server}`} name={server} />}
          {/* Who calls the server and what breaks if it fails, from traces (VEY-125). */}
          {data && advanced && tab === "overview" && (
            <DependenciesPanel
              id={`database:${data.card.environment ?? ""}:${engine} ${server}`}
              name={server}
              environment={data.card.environment}
            />
          )}
        </BlockPage>
      </ServerAlerts.Provider>
      <HiddenPanels root={page} />
    </PageRoot>
  );
}

/**
 * The server's health from its open alerts, as its weather on the home (ADR 0007).
 *
 * @param alerts - Its open alerts, or null when unknown.
 * @returns Critical or Warning from the worst, Ok without any or with advice only, or null when unknown.
 */
function healthFrom(alerts: AlertListItem[] | null): BlockHealth | null {
  if (alerts === null) {
    return null;
  }

  // The server sends them the worst first (VEY-68).
  const worst = alerts[0]?.severity;

  // Advice counts against nothing (ADR 0061).
  return worst === undefined || worst === "Advice" ? "Ok" : worst;
}

/**
 * The server's facts for its header (VEY-192): the engine, the machine, how long it has run, and its environment; how
 * fresh the data is, for Advanced.
 *
 * @param engine - The engine from the address.
 * @param database - The screen's data, once loaded.
 */
function serverFacts(engine: string, database: DatabaseMetrics | null): HeroFact[] {
  const card = database?.card;
  const machine = [
    card?.cpus ? `${card.cpus} CPUs` : null,
    card?.memoryBytes ? `${formatAmount(card.memoryBytes)} in use` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return [
    { icon: "database", text: engineName(engine) },
    { icon: "cpu", text: machine || null },
    { icon: "clock", text: card?.uptimeSeconds ? `Up ${formatSpan(card.uptimeSeconds)}` : null },
    { icon: "globe", text: card?.environment },
    { icon: "clock", text: card ? `Last point ${formatAgo(card.lastSeen, new Date())}` : null, advanced: true },
  ];
}

/** Props for {@link Numbers}. */
interface NumbersProps {
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** The server's figures. */
  database: DatabaseMetrics;
  /** Whether the Advanced view is on. */
  advanced: boolean;
}

/**
 * Scrolls to the panel a heading names and pulses it (VEY-83), as a figure leads to the chart it sums up. The panel is
 * found from its heading, since the heading's ID is the one the panel has.
 *
 * @param heading - The ID of the panel's heading.
 */
function showPanel(heading: string): void {
  const panel = document.getElementById(heading)?.closest("section");

  if (!panel) {
    return;
  }

  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  // jsdom has no scrolling, so the call is skipped there.
  panel.scrollIntoView?.({ block: "center", behavior: still ? "auto" : "smooth" });
  pulseOnce(panel);
}

/**
 * The numbers that say whether the server is fine, each with its line over the range. Each leads to what it sums up
 * (ADR 0058): blocked sessions and deadlocks to the Blocking area, the longest query and the workload to Live,
 * connections to the sessions chart below, keeping the range. Page life has nothing behind it.
 */
function Numbers({ engine, server, database, advanced }: NumbersProps) {
  const [params] = useSearchParams();
  const { card } = database;
  const area = (id: string, says: string): Lead => ({ href: areaHref(engine, server, id, params), says });

  return (
    <section className="database-tiles" aria-label="Now">
      <FigureTile
        label="Batch requests"
        help={
          "SQL Server's Batch Requests/sec counter: batches of statements received a " +
          "second, read every 15 seconds; the line covers the range. It is the workload. " +
          "Read it against this server's usual for the hour; a sudden drop can mean the " +
          "applications cannot reach it."
        }
        value={formatRate(card.batchRequests)}
        unit="/s"
        line={database.requests}
        lead={area("live", "See it live")}
      />
      <FigureTile
        label="Connections"
        help={
          "SQL Server's User Connections counter, read every 15 seconds. A steady number is " +
          "normal. A climb that never comes down often means an application leaks " +
          "connections or its pool keeps growing."
        }
        value={whole(card.connections)}
        line={database.connections}
        lead={{ onOpen: () => showPanel("database-activity"), says: "See them over the range" }}
      />
      <FigureTile
        label="Blocked"
        help={
          "SQL Server's Processes blocked counter: sessions waiting for a lock another " +
          "session holds, read every 15 seconds. 0 is normal. The blocking rule raises an " +
          "alert when sessions stay blocked for 5 minutes; the Live tab shows who holds " +
          "them up."
        }
        value={whole(card.blocked)}
        unit="sessions"
        line={database.blocked}
        warn={card.blocked !== null && card.blocked > 0}
        lead={area("blocking", "See them on Blocking")}
      />
      <FigureTile
        label="Deadlocks"
        help={
          "Deadlocks in the last 15 minutes, from SQL Server's Number of Deadlocks/sec " +
          "counter. In a deadlock SQL Server ends one of the sessions, and its application " +
          "gets error 1205. Any is worth a look on the Blocking tab."
        }
        value={whole(card.deadlocks)}
        unit="in 15 min"
        line={database.deadlocks}
        warn={card.deadlocks !== null && card.deadlocks > 0}
        lead={area("blocking", "See them on Blocking")}
      />
      {advanced && (
        <FigureTile
          label="Page life"
          help={
            "Page life expectancy: how many seconds a data page stays in memory, from SQL " +
            "Server's counter, read every 15 seconds. Higher is better. A sharp fall means " +
            "queries read more than memory holds, often a scan that an index would avoid."
          }
          value={whole(card.pageLifeSeconds)}
          unit="s"
          line={database.pageLife}
          lead={null}
        />
      )}
      <FigureTile
        label="Longest query"
        help={
          "The longest running query in any database now, from sys.dm_exec_requests, read " +
          "every minute. Amber from 5 minutes; the long query rule gives advice from 5 " +
          "minutes and raises a warning from 30."
        }
        value={card.longestQuerySeconds === null ? "–" : formatClock(card.longestQuerySeconds)}
        unit={card.longestQuerySeconds !== null && card.longestQuerySeconds >= 60 ? "min" : "s"}
        line={database.longestQuery}
        warn={card.longestQuerySeconds !== null && card.longestQuerySeconds >= 300}
        lead={area("live", "See it live")}
      />
    </section>
  );
}

/** Connections, blocked sessions, and the longest query over the range. Advanced only. */
function Activity({ engine, server, database }: { engine: string; server: string; database: DatabaseMetrics }) {
  const [params] = useSearchParams();

  return (
    <section data-panel className="metric-panel" aria-labelledby="database-activity">
      <PanelHead
        id="database-activity"
        name="Sessions"
        help={
          "User connections and blocked sessions over the range, from SQL Server's User " +
          "Connections and Processes blocked counters, read every 15 seconds. Blocked " +
          "sessions that rise with connections mean requests pile up behind one that holds " +
          "a lock."
        }
      >
        <span>connections and blocked sessions</span>
      </PanelHead>
      <TimeChart
        title="Sessions"
        marksPanel
        tallest={320}
        format={(value) => whole(value)}
        series={[
          seriesOf(database.connections, "var(--accent)", { name: "Connections", filled: true }),
          seriesOf(database.blocked, "var(--warning-fg)", { name: "Blocked" }),
        ]}
        moment={(moment) => ({
          href: liveAtHref(engine, server, moment.at, params),
          says: "Click to see the sessions at that moment",
        })}
      />
    </section>
  );
}

/** Props for {@link Databases}. */
interface DatabasesProps {
  /** The server's databases, the largest first; its own only when System is on. */
  databases: DatabasePart[];
  /** The server's own databases the server left out. */
  hidden: HiddenRows;
  /** Whether the Advanced view is on. */
  advanced: boolean;
}

/**
 * Each database with its size and last full backup; Advanced adds growth, I/O latency, and its longest query. In the
 * Advanced view a database's row opens its details below, keeping the address; in the Simple view the row is where a
 * finding leads, and leads nowhere further (ADR 0058).
 */
function Databases({ databases, hidden, advanced }: DatabasesProps) {
  const location = useLocation();
  const listed = databases;
  const columns: TableColumn<DatabasePart>[] = [
    {
      key: "name",
      title: "Name",
      cell: (database) => (
        <HashTarget id={databaseRowId(database.name)}>
          {database.name}
          {database.system && <SystemTag />}
        </HashTarget>
      ),
    },
    {
      key: "size",
      title: "Size",
      cell: (database) => (database.sizeBytes === null ? "–" : formatAmount(database.sizeBytes)),
      align: "end",
    },
    ...(advanced
      ? [
          {
            key: "growth",
            title: "Growth / day",
            cell: (database: DatabasePart) =>
              database.growthBytesPerDay === null ? "–" : `+${formatAmount(database.growthBytesPerDay)}`,
            align: "end" as const,
            priority: 2 as const,
          },
        ]
      : []),
    { key: "backup", title: "Last full backup", cell: (database) => <Backup database={database} /> },
    ...(advanced
      ? [
          {
            key: "latency",
            title: "I/O latency",
            cell: (database: DatabasePart) =>
              database.ioLatencySeconds === null ? "–" : formatSeconds(database.ioLatencySeconds),
            align: "end" as const,
            priority: 3 as const,
          },
        ]
      : []),
  ];

  return (
    <section data-panel className="metric-panel" aria-labelledby="database-databases">
      <PanelHead
        id="database-databases"
        name="Databases"
        help={
          "Each database with the size of its files (sys.master_files) and the age of its " +
          "last full backup (msdb's backup history), read every minute. A backup reads as " +
          "late from 26 hours, the backup rule's warning. Advanced adds growth a day and " +
          "the average I/O latency of its files, read every 15 seconds; a rise means " +
          "storage slows the queries down."
        }
      >
        <span>{listed.length === 1 ? "1 database" : `${listed.length} databases`}</span>
      </PanelHead>
      {listed.length === 0 ? (
        <p className="metrics-empty" data-panel-empty>
          The server reports no databases.
        </p>
      ) : (
        <DataTable
          label="Databases"
          columns={columns}
          rows={listed}
          rowKey={(database) => database.name}
          row={(database) =>
            advanced
              ? {
                  href: partHref(location, databaseDetailId(database.name)),
                  says: "Click to see its files, log, backups, and checks",
                }
              : null
          }
          sort={null}
        />
      )}
      <SystemHidden hidden={hidden} noun="database" />
    </section>
  );
}

/** The age of a database's last full backup, late from the backup-age rule's default warning. */
function Backup({ database }: { database: DatabasePart }) {
  if (database.backupAgeSeconds === null) {
    return <span className="database-badge none">{database.name === "tempdb" ? "not backed up" : "never"}</span>;
  }

  const late = database.backupAgeSeconds >= lateBackupHours * 3600;

  return (
    <span className={late ? "database-badge late" : "database-badge ok"}>
      {formatSpan(database.backupAgeSeconds)} ago
    </span>
  );
}

/** A whole number, or a dash. */
function whole(value: number | null): string {
  return value === null ? "–" : Math.round(value).toLocaleString("en-US");
}

/** Seconds as a clock, `2:14` for two minutes, `1:02:14` from an hour; under a minute, the seconds alone. */
function formatClock(seconds: number): string {
  const total = Math.round(seconds);

  if (total < 60) {
    return String(total);
  }

  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");

  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}
