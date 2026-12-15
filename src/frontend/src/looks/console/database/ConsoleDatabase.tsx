import { useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

import type { ServerMachine } from "../../../api/types";
import { formatBytes } from "../../../home/homeFormat";
import { DatabaseScreen } from "../../../metrics/DatabaseScreen";
import { NeedsYou } from "../../../metrics/NeedsYou";
import { BlockingTab } from "../../../metrics/database/BlockingTab";
import { EventsTab } from "../../../metrics/database/EventsTab";
import { JobsTab } from "../../../metrics/database/JobsTab";
import { movedTabAddress } from "../../../metrics/database/leads";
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
import { WaitsArea } from "../../../metrics/database/WaitsArea";
import { WatchMachine } from "../../../metrics/database/WatchMachine";
import { useOpenAlerts } from "../../../metrics/database/useOpenAlerts";
import { useServerIssues } from "../../../metrics/database/useServerIssues";
import { useServerBackups, useServerOverview } from "../../../metrics/database/useServerOverview";
import { rangeOf } from "../../../metrics/metricRange";
import { OwnPageOnly, PageRoot, usePageParams } from "../../../ui/embedded";
import { ScreenBar } from "../../../ui/ScreenBar";
import { useViewMode } from "../../../ui/ViewToggle";
import { HiddenPanels, PanelsToggle, useEmptyPanels } from "../../../session/EmptyPanels";
import { SqlBackupsTab } from "./SqlBackupsTab";
import { SqlBlockingTab } from "./SqlBlockingTab";
import { SqlOverviewTab } from "./SqlOverviewTab";
import { SqlStorageTab } from "./SqlStorageTab";
import { productName, timeWords } from "./sqlParts";
import "./consoleDatabase.css";
import { IgnoredHere } from "../../../alerts/IgnoredHere";
import { SilentBanner } from "../../../alerts/SilentBanner";
import { DependenciesPanel } from "../../../topology/DependenciesPanel";
import { useShell } from "../../../app/shellContext";
import { adviceArea, AreaStrip, keepView, ThingLine } from "../../../things/ThingParts";
import { ThingAdvice } from "../../../advice/ThingAdvice";
import { alertState } from "../../../things/heroState";
import { ThingHero, type HeroFact } from "../../../things/ThingHero";
import { useThingSummary } from "../../../things/useThingSummary";
import { useAssistantPage } from "../../../assistant";
import { sqlServerAssistant } from "./ConsoleDatabase.assistant";

/**
 * Console's areas of a SQL Server (ADR 0058), in the order of reference screenshots 1 and 3; the strip puts the worst
 * first. The Overview is the area called Now, at the server's own address.
 */
const tabs = [
  { id: "overview", label: "Now" },
  { id: "blocking", label: "Blocking" },
  { id: "backups", label: "Backups" },
  { id: "storage", label: "Storage" },
  { id: "live", label: "Live" },
  { id: "queries", label: "Queries" },
  { id: "waits", label: "Waits" },
  { id: "jobs", label: "Jobs", advanced: true },
  { id: "events", label: "Events", advanced: true },
  { id: "server", label: "Server", advanced: true },
] as const;

/** One of {@link tabs}, or the Advice area, which the strip shows only when the server has advice (ADR 0067). */
type TabId = (typeof tabs)[number]["id"] | "advice";

/**
 * Console's SQL Server page (VEY-75, reference screenshots 1, 3, and 8; ADR 0058): the machine in the row, with the
 * line saying what needs the person and the pin, then the strip of its areas: Now, Blocking, Backups, and Storage drawn
 * from one overview read and the backup history (ADR 0025), and the areas every look shares for Live, Queries, Waits,
 * Jobs, Events, and Server. The open area is in the address. A PostgreSQL server keeps the shared screen. A tab the
 * monitoring login may not read says so above it, with the grant that fixes it, instead of claiming all is well (VEY-58).
 * Advanced ends the Overview with the server's dependencies (VEY-125). Under the head, what needs you lists the open
 * alerts with how to fix each (VEY-242); Jobs, Events, and Server are areas only Advanced shows.
 */
export function ConsoleDatabase() {
  const { engine = "" } = usePageParams();

  return isPostgres(engine) ? <DatabaseScreen /> : <SqlServerScreen />;
}

/** The SQL Server screen itself. */
function SqlServerScreen() {
  const { engine = "", server = "", area } = usePageParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const { status } = useShell();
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
  // The address names the area; links older than areas name it as their tab.
  const asked = area ?? params.get("tab");
  const tab: TabId = asked === adviceArea.id ? "advice" : (shown.find((one) => one.id === asked)?.id ?? "overview");
  const base = `/databases/${encodeURIComponent(engine)}/${encodeURIComponent(server)}`;
  const pathOf = (id: string) => (id === "now" || id === "overview" ? base : `${base}/${id}`);
  // The strip's states follow the open alerts, which the shell's live snapshot counts.
  const summary = useThingSummary("database", `${engine} ${server}`, null, status.snapshot?.counts);
  const backups = useServerBackups(engine, server, range, system);
  // The range's alerts and events, which the Performance chart marks where they happened (VEY-232).
  const issues = useServerIssues(
    engine,
    server,
    range,
    tab === "overview" && overview.data ? { from: overview.data.from, to: overview.data.to } : null,
  );
  const permissions = usePermissions(engine, server);
  // Admins may watch the server's machine in one click, through the agent already on it (VEY-107).
  const machine = useWatchMachine(server);
  const blind = blindingGaps(permissions, tab).length > 0;
  // A link older than areas names its area as `?tab=`; the address moves to the area's own, so the area's links, Back,
  // and a shared link all name it the same way (ADR 0058).
  const moved = movedTabAddress(engine, server, area, params, hash, (one) => tabs.some((known) => known.id === one));
  const explained = useMemo(
    () => (overview.data ? { server, overview: overview.data, alerts } : null),
    [server, overview.data, alerts],
  );

  // The Assistant explains the overview (ADR 0070); the other areas get their entries later.
  useAssistantPage(tab === "overview" ? sqlServerAssistant : null, explained, `database::${engine} ${server}`);

  useEffect(() => {
    if (moved) {
      navigate(moved, { replace: true });
    }
  }, [moved, navigate]);

  /** Opens an area, keeping the view, with the moment Live opens at when given. */
  function go(next: TabId, extra: Record<string, string | null> = {}) {
    const changed = new URLSearchParams(params);

    changed.delete("tab");
    Object.entries(extra).forEach(([key, value]) => (value === null ? changed.delete(key) : changed.set(key, value)));

    const query = changed.toString();

    navigate(`${pathOf(next)}${query ? `?${query}` : ""}`);
  }

  return (
    <PageRoot ref={page} className="cn-screen sq" data-view={mode} data-panels={panels}>
      <ScreenBar
        trail={[
          { label: "Databases", to: "/databases" },
          // The open tab ends the trail, and the server's name leads back to its overview (VEY-83).
          tab === "overview"
            ? { label: server }
            : {
                label: server,
                to: keepView(base, params),
              },
          ...(tab === "overview"
            ? []
            : [{ label: tab === "advice" ? adviceArea.label : (tabs.find((one) => one.id === tab)?.label ?? tab) }]),
        ]}
        view
      >
        <PanelsToggle />
      </ScreenBar>
      <OwnPageOnly>
        {/* The server's card (VEY-88), the header every kind now wears (VEY-192). */}
        <div data-assistant-part="state" className="as-part-frame">
          <ThingHero
            kind="database"
            name={server}
            state={alertState(alerts, server)}
            pin={`database::${engine} ${server}`}
            line={summary && <ThingLine summary={summary} pathOf={pathOf} />}
            facts={overview.data ? machineFacts(overview.data.machine) : []}
            actions={[
              { label: "Monitoring settings", icon: "settings", to: "/settings?section=Databases", inEdit: true },
            ]}
          />
        </div>

        <WatchMachine state={machine} />

        {/* While the server sends nothing, its page says since when, and leads to why (VEY-249). */}
        <SilentBanner alerts={alerts} />

        <div data-assistant-part="areas" className="as-part-frame">
          <AreaStrip
            areas={shown.map((one) => ({
              id: one.id === "overview" ? "now" : one.id,
              label: one.label,
              advanced: "advanced" in one,
            }))}
            open={tab === "overview" ? "now" : tab}
            summary={summary}
            pathOf={pathOf}
          />
        </div>

        {/* What needs you, under the head in both views: each open alert of the open area leads to what it means
            and how to fix it (VEY-242); Now lists them all. Inside an incident the incident lists them. */}
        {alerts && alerts.length > 0 && (
          <div data-assistant-part="needs" className="as-part-frame">
            <NeedsYou
              kind="database"
              name={`${engine} ${server}`}
              alerts={alerts}
              area={tab === "overview" ? "now" : tab}
              areaLabel={tab === "advice" ? adviceArea.label : (tabs.find((one) => one.id === tab)?.label ?? tab)}
            />
          </div>
        )}
      </OwnPageOnly>

      {overview.error && (
        <p className="cn-error" role="alert">
          Could not refresh: {overview.error}
        </p>
      )}
      {overview.notFound && <p className="cn-empty">{server} has sent nothing yet. Its agent reads it every minute.</p>}
      <PermissionNotice permissions={permissions} tab={tab} server={server} />
      {tab === "overview" && <IgnoredHere kind="database" name={`${engine} ${server}`} className="advanced-only" />}

      {tab === "overview" && overview.data && (
        <SqlOverviewTab overview={overview.data} backups={backups.data} alerts={alerts} issues={issues} />
      )}
      {/* Who calls the server and what breaks if it fails (VEY-125); the overview read names no environment. */}
      {tab === "overview" && advanced && overview.data && (
        <DependenciesPanel id={`database::${engine} ${server}`} name={server} environment={null} />
      )}
      {tab === "blocking" && overview.data && (
        <>
          <SqlBlockingTab overview={overview.data} />
          {/* The episodes and deadlocks of the range are its history, read only for Advanced (ADR 0058). */}
          {advanced && <BlockingTab engine={engine} server={server} range={range} advanced={advanced} />}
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
      {tab === "waits" && (
        <WaitsArea engine={engine} server={server} range={range} advanced={advanced} backupsArea="backups" />
      )}
      {tab === "jobs" && <JobsTab engine={engine} server={server} advanced={advanced} blind={blind} />}
      {tab === "events" && <EventsTab engine={engine} server={server} range={range} advanced={advanced} />}
      {tab === "server" && (
        <ServerTab engine={engine} server={server} range={range} advanced={advanced} blind={blind} />
      )}
      {/* The server's findings and tuning advice, and its advice alerts, from the Advice list (ADR 0067). */}
      {tab === "advice" && <ThingAdvice thing={`database::${engine} ${server}`} name={server} />}
      <HiddenPanels root={page} />
    </PageRoot>
  );
}

/**
 * The instance and its machine as the header's facts, as the reference's header: version, OS, CPUs, memory, and
 * uptime; the edition and the databases are for Advanced.
 */
function machineFacts(machine: ServerMachine): HeroFact[] {
  const os =
    machine.osName && [machine.osName, machine.osRelease && `(${machine.osRelease})`].filter(Boolean).join(" ");
  const size = [
    machine.cpus && `${machine.cpus} vCPU`,
    machine.memoryBytes && `${formatBytes(machine.memoryBytes)} RAM`,
  ]
    .filter(Boolean)
    .join(" · ");

  return [
    { icon: "database", text: machine.version ? productName(machine.version, machine.updateLevel) : null },
    { icon: "monitor", text: os || null },
    { icon: "cpu", text: size || null },
    { icon: "clock", text: machine.uptimeSeconds === null ? null : `Up ${timeWords(machine.uptimeSeconds)}` },
    { icon: "layers", text: machine.edition || null, advanced: true },
    {
      icon: "archive",
      text: `${machine.databases} ${machine.databases === 1 ? "database" : "databases"}`,
      advanced: true,
    },
  ];
}
