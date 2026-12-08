import { Link, useSearchParams } from "react-router";

import { rulePath } from "../alerts/rulePath";
import { containerPath } from "../alerts/ruleWords";
import { api } from "../api/client";
import { useAssistantPage } from "../assistant";
import type { HostRow, ResourceQuery } from "../api/types";
import { useShell } from "../app/shellContext";
import { useIsAdmin } from "../session/useIsAdmin";
import { formatRatio } from "../home/homeFormat";
import { seenWords } from "./resourceFormat";
import { HealthPill, ResourceScreen, Share, type ResourceColumn, type ResourceFilter } from "./ResourceScreen";
import { ThingName } from "../things/ThingName";
import { listQuery } from "./listQuery";
import { useResourcePages } from "./useResourcePages";
import { containersAssistant, hostsAssistant } from "./HostsScreen.assistant";
import { explorePath } from "../explore/exploreAddress";

const filters: ResourceFilter[] = [
  {
    name: "kind",
    label: "Kind",
    options: [
      { value: "", label: "Hosts and containers" },
      { value: "host", label: "Hosts" },
      { value: "container", label: "Containers" },
    ],
  },
  {
    name: "health",
    label: "Health",
    options: [
      { value: "", label: "Any" },
      { value: "critical", label: "Critical" },
      { value: "warning", label: "Warning" },
      { value: "ok", label: "Healthy" },
    ],
  },
  {
    name: "state",
    label: "State",
    options: [
      { value: "", label: "Online and silent" },
      { value: "online", label: "Online" },
      { value: "silent", label: "Silent" },
    ],
  },
  {
    name: "sort",
    label: "Sort",
    options: [
      { value: "worst", label: "Worst first" },
      { value: "name", label: "By name" },
    ],
  },
];

/** The columns, with the time the list was drawn for Last seen. */
function columnsAt(now: number): ResourceColumn<HostRow>[] {
  return [
    {
      title: "Name",
      cell: (row) =>
        row.kind === "container" ? (
          <ThingName kind="container" name={`${row.parent}/${row.name}`}>
            {row.name}
          </ThingName>
        ) : (
          <ThingName kind="host" name={row.name} />
        ),
    },
    {
      title: "Kind",
      wide: true,
      advanced: true,
      cell: (row) => (
        <span className="rs-muted">
          {row.kind === "host"
            ? `Host${row.os ? ` · ${row.os}` : ""}`
            : `Container${row.parent ? ` · ${row.parent}` : ""}`}
        </span>
      ),
    },
    { title: "Health", cell: (row) => <HealthPill health={row.health} silent={row.silent} name={row.name} /> },
    { title: "CPU", cell: (row) => <Share ratio={row.cpuRatio} /> },
    { title: "Memory", wide: true, cell: (row) => <Share ratio={row.memoryRatio} /> },
    { title: "Fullest disk", wide: true, cell: (row) => <Share ratio={row.fullestDiskRatio} /> },
    {
      title: "Runs",
      wide: true,
      cell: (row) => (
        <span className="rs-muted">
          {row.runsCount === 0 ? (
            "—"
          ) : (
            <>
              {row.runsCount} ·{" "}
              {row.runs.slice(0, 2).map((service, index) => (
                <span key={service}>
                  {index > 0 && ", "}
                  <Link className="rs-cell-link" to={`/services/${encodeURIComponent(service)}`}>
                    {service}
                  </Link>
                </span>
              ))}
              {row.runsCount > 2 ? " …" : ""}
            </>
          )}
        </span>
      ),
    },
    { title: "Last seen", numeric: true, advanced: true, cell: (row) => seenWords(row.lastSeenAt, now) },
  ];
}

/** A host's screen. */
function hostPath(name: string): string {
  return `/hosts/${encodeURIComponent(name)}`;
}

/** What a filling disk means and how to fix it, with its open alert (VEY-83). */
function fillingRule(disk: { host: string; mount: string }): string {
  return rulePath("disk-filling", { kind: "host", name: disk.host, part: disk.mount });
}

/** Props for {@link HostsScreen}. */
interface HostsScreenProps {
  /** Only hosts or only containers, as the menu lists them; both, with a filter between them, when left out. */
  kind?: "host" | "container";
}

/** What a list of one kind is called and says of itself. */
const kindWords = {
  host: { title: "Hosts", intro: "Every machine Veyra knows, online or not, with what runs on it." },
  container: { title: "Containers", intro: "Every container Veyra knows, online or not, and the host it runs on." },
};

/**
 * A list's request for one kind only, when the screen lists one.
 *
 * @param request - The request the filters make.
 * @param kind - The kind, or undefined for both.
 * @param cursor - Where the page starts.
 * @returns The request.
 */
function oneKind(request: Omit<ResourceQuery, "cursor">, kind: HostsScreenProps["kind"], cursor: string | null) {
  return { ...request, filters: kind ? { ...request.filters, kind } : request.filters, cursor };
}

/** The hosts alone, as the menu's Hosts entry lists them (ADR 0058). */
export function HostsOnlyScreen() {
  return <HostsScreen kind="host" />;
}

/** The containers alone, as the menu's Containers entry lists them (ADR 0058). */
export function ContainersScreen() {
  return <HostsScreen kind="container" />;
}

/**
 * The hosts and containers (ADR 0022), or one kind of them as the menu lists them (ADR 0058): every machine and
 * container Veyra knows, online or not, with CPU, memory, the fullest disk, and what runs on it. A host that goes
 * silent stays listed, so a dead machine is never missing. Figures and order come from the server.
 *
 * @param props.kind - Only hosts or only containers; both when left out.
 */
export function HostsScreen({ kind }: HostsScreenProps = {}) {
  const [params] = useSearchParams();
  const { status, time } = useShell();
  const query = listQuery(params, time, status.environment, ["kind", "health", "state", "sort", "search"]);
  // The menu lists hosts and containers apart (ADR 0058), so a list of one kind asks only for it.
  const list = useResourcePages(`${kind ?? ""}|${query.key}`, (cursor, signal) =>
    api.resourceHosts(oneKind(query.request(), kind, cursor), signal),
  );
  const admin = useIsAdmin();
  const header = list.header;
  const silent = header ? header.known - header.online : 0;

  // The menu lists hosts and containers apart (ADR 0058); each list has its own entry.
  useAssistantPage(kind === "container" ? containersAssistant : hostsAssistant, header, null);
  const [now] = [Date.parse(time?.window().to ?? new Date(0).toISOString())];

  return (
    <ResourceScreen
      openOnlyItem
      title={kind ? kindWords[kind].title : "Hosts & containers"}
      actions={
        // Agents watch hosts and their containers; Admins set them up on Settings → Agents (VEY-83).
        admin ? (
          <Link className="button primary" to="/settings?section=Agents">
            Watch a host
          </Link>
        ) : undefined
      }
      intro={
        kind ? kindWords[kind].intro : "Every machine and container Veyra knows, online or not, with what runs on it."
      }
      state={
        header && (silent > 0 || header.disksFilling > 0)
          ? {
              words: `${silent} silent · ${header.disksFilling} disk filling`,
              tone: header.disksFilling > 0 ? "bad" : "warn",
              to: header.disksFillingFirst ? fillingRule(header.disksFillingFirst) : "/hosts?state=silent",
            }
          : null
      }
      figures={
        header
          ? [
              {
                label: "Hosts online",
                value: (
                  <>
                    {header.online} <small>/ {header.known}</small>
                  </>
                ),
                detail: silent > 0 ? `${silent} silent` : "all reporting",
                tone: silent > 0 ? "warn" : undefined,
                help: "Hosts and containers that reported in the last 5 minutes, of every one Veyra has seen while its metrics are kept.",
                to: silent > 0 ? "/hosts?state=silent" : undefined,
              },
              {
                advanced: true,
                label: "Containers",
                value: header.containers,
                detail: "among them",
                help: "Containers, as their runtime reports them through the agent's Docker receiver.",
                to: "/containers",
              },
              {
                label: "CPU, average",
                value: formatRatio(header.cpuAverage),
                detail: header.cpuBusiest
                  ? `busiest ${header.cpuBusiest.name} ${formatRatio(header.cpuBusiest.ratio)}`
                  : "no CPU reported",
                help: "The average CPU use across the hosts and containers in the time range, and the busiest one.",
                to: header.cpuBusiest ? hostPath(header.cpuBusiest.name) : undefined,
              },
              {
                advanced: true,
                label: "Memory, average",
                value: formatRatio(header.memoryAverage),
                detail: header.memoryFullest
                  ? `fullest ${header.memoryFullest.name} ${formatRatio(header.memoryFullest.ratio)}`
                  : "no memory reported",
                help: "The average memory use across the hosts and containers, and the fullest one.",
                to: header.memoryFullest ? hostPath(header.memoryFullest.name) : undefined,
              },
              {
                label: "Disks filling",
                value: header.disksFilling,
                detail: header.disksFillingFirst
                  ? `${header.disksFillingFirst.host} ${header.disksFillingFirst.mount} full in ~${header.disksFillingFirst.hoursLeft} h`
                  : "none fills within 30 days",
                tone: header.disksFilling > 0 ? "bad" : undefined,
                help: "Disks whose growth fills them within 30 days, worked out from their last hours; the first to fill is named. Open it for what it means and how to fix it.",
                to: header.disksFillingFirst ? fillingRule(header.disksFillingFirst) : undefined,
              },
            ]
          : []
      }
      filters={kind ? filters.filter((filter) => filter.name !== "kind") : filters}
      find="Find a host or container"
      listName="Hosts & containers"
      listHelp="Every host and container, worst first: critical, warning, silent ones, then the rest. Open one for its charts and disks."
      columns={columnsAt(now)}
      items={list.items}
      keyOf={(row) => `${row.kind}/${row.name}`}
      linkOf={(row) =>
        row.kind === "host"
          ? hostPath(row.name)
          : row.parent
            ? containerPath({ kind: "container", name: row.name, part: row.parent })
            : `${explorePath("metrics")}?search=${encodeURIComponent(row.name)}`
      }
      total={list.total}
      note="Known hosts stay listed when they go silent, so a dead machine is never missing."
      more={list.more}
      loading={list.loading}
      error={list.error}
      onMore={list.loadMore}
    />
  );
}
