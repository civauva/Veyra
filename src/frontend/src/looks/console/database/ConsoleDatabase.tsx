import { useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import type { ServerMachine } from "../../../api/types";
import { formatBytes } from "../../../home/homeFormat";
import { DatabaseScreen } from "../../../metrics/DatabaseScreen";
import { BlockingTab } from "../../../metrics/database/BlockingTab";
import { EventsTab } from "../../../metrics/database/EventsTab";
import { JobsTab } from "../../../metrics/database/JobsTab";
import { LiveTab } from "../../../metrics/database/LiveTab";
import { blindingGaps, PermissionNotice } from "../../../metrics/database/PermissionNotice";
import { tabsLeftOut } from "../../../metrics/database/platforms";
import { usePermissions } from "../../../metrics/database/usePermissions";
import { isPostgres } from "../../../metrics/database/postgres";
import { QueriesTab } from "../../../metrics/database/QueriesTab";
import { ServerTab } from "../../../metrics/database/ServerTab";
import { StorageTab } from "../../../metrics/database/StorageTab";
import { useSystemShown } from "../../../metrics/database/SystemFilter";
import { useWatchMachine } from "../../../metrics/database/useWatchMachine";
import { WatchMachine } from "../../../metrics/database/WatchMachine";
import { useOpenAlerts } from "../../../metrics/database/useOpenAlerts";
import { useServerBackups, useServerOverview } from "../../../metrics/database/useServerOverview";
import { rangeOf } from "../../../metrics/metricRange";
import { BlockArt } from "../../../ui/BlockArt";
import { ScreenBar } from "../../../ui/ScreenBar";
import { useViewMode } from "../../../ui/ViewToggle";
import { HiddenPanels, PanelsToggle, useEmptyPanels } from "../../../session/EmptyPanels";
import { ConsoleIcon, type ConsoleIconName } from "../ConsoleIcon";
import { SqlBackupsTab } from "./SqlBackupsTab";
import { SqlBlockingTab } from "./SqlBlockingTab";
import { SqlOverviewTab } from "./SqlOverviewTab";
import { SqlStorageTab } from "./SqlStorageTab";
import { productName, timeWords } from "./sqlParts";
import "./consoleDatabase.css";
import { IgnoredHere } from "../../../alerts/IgnoredHere";

/** Console's tabs of a SQL Server, in the order of reference screenshots 1 and 3. */
const tabs = [
  { id: "overview", label: "Overview" },
  { id: "blocking", label: "Blocking" },
  { id: "backups", label: "Backups" },
  { id: "storage", label: "Storage" },
  { id: "live", label: "Live" },
  { id: "queries", label: "Queries" },
  { id: "jobs", label: "Jobs" },
  { id: "events", label: "Events" },
  { id: "server", label: "Server" },
] as const;

/** One of {@link tabs}. */
type TabId = (typeof tabs)[number]["id"];

/**
 * Console's SQL Server screen (VEY-75, reference screenshots 1, 3, and 8): the machine in the header, then Overview,
 * Blocking, Backups, and Storage drawn from one overview read and the backup history (ADR 0025), and the tabs every
 * look shares for Live, Queries, Jobs, Events, and Server. A PostgreSQL server keeps the shared screen. A tab the
 * monitoring login may not read says so above it, with the grant that fixes it, instead of claiming all is well (VEY-58).
 */
export function ConsoleDatabase() {
  const { engine = "" } = useParams();

  return isPostgres(engine) ? <DatabaseScreen /> : <SqlServerScreen />;
}

/** The SQL Server screen itself. */
function SqlServerScreen() {
  const { engine = "", server = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const range = rangeOf(params);
  const [system] = useSystemShown();
  const [mode, setMode] = useViewMode();
  // Cards with nothing in the range are hidden unless the person shows them all (ADR 0054).
  const { panels } = useEmptyPanels();
  const page = useRef<HTMLElement>(null);
  const advanced = mode === "advanced";
  const overview = useServerOverview(engine, server, range, system);
  const { alerts } = useOpenAlerts("database", `${engine} ${server}`);
  const leftOut = tabsLeftOut(overview.data?.machine.platform);
  const shown = tabs.filter((one) => !leftOut?.tabs.includes(one.id));
  const tab: TabId = shown.find((one) => one.id === params.get("tab"))?.id ?? "overview";
  const backups = useServerBackups(engine, server, range, system);
  const permissions = usePermissions(engine, server);
  // Admins may watch the server's machine in one click, through the agent already on it (VEY-107).
  const machine = useWatchMachine(server);
  const blind = blindingGaps(permissions, tab).length > 0;
  const warnings = alerts?.filter((alert) => alert.severity === "Warning").length ?? 0;
  const open = alerts?.length ?? 0;

  function go(next: TabId, extra: Record<string, string | null> = {}) {
    setParams(
      (current) => {
        const changed = new URLSearchParams(current);

        if (next === "overview") {
          changed.delete("tab");
        } else {
          changed.set("tab", next);
        }

        Object.entries(extra).forEach(([key, value]) =>
          value === null ? changed.delete(key) : changed.set(key, value),
        );

        return changed;
      },
      { replace: true },
    );
  }

  return (
    <main ref={page} className="cn-screen sq" data-view={mode} data-panels={panels}>
      <ScreenBar
        trail={[
          { label: "Databases", to: "/resources/databases" },
          // The open tab ends the trail, and the server's name leads back to its overview (VEY-83).
          tab === "overview"
            ? { label: server }
            : {
                label: server,
                to: `/metrics/databases/${encodeURIComponent(engine)}/${encodeURIComponent(server)}`,
              },
          ...(tab === "overview" ? [] : [{ label: tabs.find((one) => one.id === tab)?.label ?? tab }]),
        ]}
        view
      >
        <PanelsToggle />
      </ScreenBar>
      {/* The server's card (VEY-88): its picture lit in its state, its name and state, and its facts with icons. */}
      <div className="sq-hero">
        <BlockArt kind="database" tone={!alerts || open === 0 ? "ok" : warnings > 0 ? "bad" : "warn"} />
        <div className="sq-hero-text">
          <h1>
            {server}
            {alerts &&
              (open === 0 ? (
                <span className="cn-pill ok">
                  <ConsoleIcon name="check" size={11} />
                  Healthy
                </span>
              ) : (
                // The server's open alerts, each with what it means and how to fix it (VEY-83).
                <Link
                  className={warnings > 0 ? "cn-pill bad" : "cn-pill warn"}
                  to={`/alerts?${new URLSearchParams({ state: "open", q: server }).toString()}`}
                >
                  {`${warnings > 0 ? "Warning" : "Caution"} · ${open} open`}
                </Link>
              ))}
          </h1>
          {overview.data && <MachineFacts machine={overview.data.machine} />}
        </div>
        <Link className="cn-button sq-monitoring" to="/settings?section=Databases">
          <ConsoleIcon name="settings" />
          Monitoring settings
        </Link>
      </div>

      <WatchMachine state={machine} />

      <nav className="cn-tabs sq-tabs" aria-label="Server">
        {shown.map((one) => (
          <button
            key={one.id}
            type="button"
            aria-current={tab === one.id ? "page" : undefined}
            onClick={() => go(one.id)}
          >
            {one.label}
          </button>
        ))}
      </nav>

      {overview.error && (
        <p className="cn-error" role="alert">
          Could not refresh: {overview.error}
        </p>
      )}
      {overview.notFound && <p className="cn-empty">{server} has sent nothing yet. Its agent reads it every minute.</p>}
      <PermissionNotice permissions={permissions} tab={tab} server={server} />
      {tab === "overview" && <IgnoredHere kind="database" name={`${engine} ${server}`} className="advanced-only" />}

      {tab === "overview" && overview.data && (
        <SqlOverviewTab overview={overview.data} backups={backups.data} alerts={alerts} onTab={(next) => go(next)} />
      )}
      {tab === "blocking" && overview.data && (
        <>
          <SqlBlockingTab overview={overview.data} onLive={() => go("live")} />
          <BlockingTab
            engine={engine}
            server={server}
            range={range}
            advanced={advanced}
            onMoment={(at) => go("live", { at })}
          />
        </>
      )}
      {tab === "backups" && (
        <SqlBackupsTab backups={backups.data} error={backups.error} block={`${engine} ${server}`} />
      )}
      {tab === "storage" && overview.data && (
        <>
          <SqlStorageTab overview={overview.data} block={`${engine} ${server}`} />
          <StorageTab engine={engine} server={server} advanced={advanced} blind={blind} />
        </>
      )}
      {tab === "live" && (
        <LiveTab
          engine={engine}
          server={server}
          at={params.get("at")}
          advanced={advanced}
          onNow={() => go("live", { at: null })}
          onAdvanced={() => setMode("advanced")}
        />
      )}
      {tab === "queries" && <QueriesTab engine={engine} server={server} range={range} advanced={advanced} />}
      {tab === "jobs" && <JobsTab engine={engine} server={server} advanced={advanced} blind={blind} />}
      {tab === "events" && <EventsTab engine={engine} server={server} range={range} advanced={advanced} />}
      {tab === "server" && (
        <ServerTab engine={engine} server={server} range={range} advanced={advanced} blind={blind} />
      )}
      <HiddenPanels root={page} />
    </main>
  );
}

/** The instance and its machine in one line, as the reference's header: version, edition, OS, CPUs, memory, uptime. */
function MachineFacts({ machine }: { machine: ServerMachine }) {
  // The engine, the machine, its size, and how long it has run; the edition and the databases are for Advanced.
  const os =
    machine.osName && [machine.osName, machine.osRelease && `(${machine.osRelease})`].filter(Boolean).join(" ");
  const size = [
    machine.cpus && `${machine.cpus} vCPU`,
    machine.memoryBytes && `${formatBytes(machine.memoryBytes)} RAM`,
  ]
    .filter(Boolean)
    .join(" · ");
  const facts: { icon: ConsoleIconName; text: string | false | null | undefined; advanced?: boolean }[] = [
    { icon: "database", text: machine.version && productName(machine.version, machine.updateLevel) },
    { icon: "monitor", text: os },
    { icon: "cpu", text: size },
    { icon: "clock", text: machine.uptimeSeconds !== null && `Up ${timeWords(machine.uptimeSeconds)}` },
    { icon: "layers", text: machine.edition, advanced: true },
    {
      icon: "archive",
      text: `${machine.databases} ${machine.databases === 1 ? "database" : "databases"}`,
      advanced: true,
    },
  ];

  return (
    <ul className="sq-hero-facts">
      {facts
        .filter((fact) => typeof fact.text === "string" && fact.text.length > 0)
        .map((fact) => (
          <li key={fact.icon} className={fact.advanced ? "advanced-only" : undefined}>
            <ConsoleIcon name={fact.icon} size={15} />
            {fact.text}
          </li>
        ))}
    </ul>
  );
}
