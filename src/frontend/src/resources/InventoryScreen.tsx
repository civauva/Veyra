import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";

import { api } from "../api/client";
import { useAssistantPage } from "../assistant";
import type { AlertRule, ThingCounts, ThingListItem } from "../api/types";
import { useShell } from "../app/shellContext";
import { engineName, ruleName } from "../alerts/ruleWords";
import { formatAgo } from "../metrics/metricFormat";
import { readThingId, thingPath } from "../things/thingId";
import { ThingName } from "../things/ThingName";
import { takesDisplayName } from "../things/useDisplayNames";
import { countAll, useThingCounts } from "../things/useThingCounts";
import { carryTime } from "../time/carryTime";
import { useViewMode } from "../ui/ViewToggle";
import {
  HealthPill,
  ResourceScreen,
  type ResourceColumn,
  type ResourceFigure,
  type ResourceFilter,
} from "./ResourceScreen";
import { listQuery } from "./listQuery";
import { useResourcePages } from "./useResourcePages";
import { inventoryAssistant, type InventoryPage } from "./InventoryScreen.assistant";

/** A kind of thing Inventory lists, with its words and what it counts. */
interface Kind {
  /** As the address and the server name it. */
  id: string;
  /** Its key in the counts. */
  key: keyof ThingCounts;
  /** Its name, many of them. */
  label: string;
  /** One of them. */
  one: string;
  /** What it counts, for its question mark. */
  help: string;
}

const kinds: Kind[] = [
  { id: "service", key: "services", label: "Services", one: "Service", help: "Applications that send telemetry." },
  { id: "database", key: "databases", label: "Databases", one: "Database server", help: "Servers an agent watches." },
  { id: "host", key: "hosts", label: "Hosts", one: "Host", help: "Machines Veyra knows, online or not." },
  { id: "container", key: "containers", label: "Containers", one: "Container", help: "Containers on the hosts." },
  { id: "job", key: "jobs", label: "Jobs", one: "Job", help: "Jobs that ran in the last 6 hours." },
  { id: "check", key: "checks", label: "Checks", one: "Uptime check", help: "Uptime checks Veyra runs itself." },
];

/** What Simple lists when the address chooses no health: what needs you, silent things included. */
const needsYou = "critical,warning,silent";

const filters: ResourceFilter[] = [
  {
    name: "health",
    label: "Health",
    // Four choices side by side; an address that names critical or warning alone is still asked of the server.
    switch: true,
    options: [
      { value: "", label: "Any" },
      { value: "critical,warning", label: "Needs you" },
      { value: "silent", label: "Silent" },
      { value: "ok", label: "Healthy" },
    ],
  },
];

/**
 * Where a thing's row leads: its page, at an area when one is named, in its own environment.
 *
 * @param item - The thing.
 * @param area - The area to open; none, or `now`, for its page as it opens.
 * @returns The address, such as `/services/checkout/routes?environment=production`.
 */
export function thingItemPath(item: ThingListItem, area: string | null = null): string {
  const thing = readThingId(item.id);

  if (!thing) {
    return "/inventory";
  }

  // A job's alerts may light its Runs (ADR 0059), which has a page of its own.
  const paged = thing.kind === "service" || thing.kind === "host" || thing.kind === "database" || thing.kind === "job";
  const path = `${thingPath(thing)}${paged && area && area !== "now" ? `/${encodeURIComponent(area)}` : ""}`;

  return thing.kind === "service" && item.environment
    ? `${path}?${new URLSearchParams({ environment: item.environment }).toString()}`
    : path;
}

/**
 * How long ago something last arrived from a thing: in days once it is two days or more, since a silent host can be
 * gone for weeks.
 *
 * @param instant - When it last arrived.
 * @param now - The current time.
 * @returns For example `4 min ago`, `5 h ago`, or `24 d ago`.
 */
export function seenAgo(instant: string, now: Date): string {
  const days = Math.floor((now.getTime() - new Date(instant).getTime()) / 86_400_000);

  return days >= 2 ? `${days} d ago` : formatAgo(instant, now);
}

/**
 * What needs you on a thing, in words: its worst alert's rule, and how many more are open.
 *
 * @param item - The thing.
 * @returns For example `Error rate and 1 more`, or null when nothing does.
 */
export function needWords(item: ThingListItem): string | null {
  if (!item.rule) {
    return null;
  }

  const more = item.criticals + item.warnings - 1;

  return more > 0 ? `${ruleName(item.rule as AlertRule)} and ${more} more` : ruleName(item.rule as AlertRule);
}

const columns: ResourceColumn<ThingListItem>[] = [
  {
    title: "Name",
    cell: (item) =>
      takesDisplayName(item.kind) ? (
        <ThingName kind={item.kind} name={item.name}>
          {item.label}
        </ThingName>
      ) : (
        item.label
      ),
  },
  // A phone keeps the name, the health, and what needs you; the kind is in the name's words often enough.
  { title: "Kind", wide: true, cell: (item) => kinds.find((kind) => kind.id === item.kind)?.one ?? item.kind },
  { title: "Health", cell: (item) => <HealthPill health={item.health} silent={item.silent} /> },
  {
    title: "What needs you",
    cell: (item) => {
      const words = needWords(item);

      // The worst alert opens the area of the thing's page it lights, with what it means and how to fix it.
      return words ? (
        <Link
          className={item.health === "Critical" ? "rs-bad rs-cell-link" : "rs-cell-link"}
          to={thingItemPath(item, item.area)}
        >
          {words}
        </Link>
      ) : (
        <span className="rs-muted">—</span>
      );
    },
  },
  {
    title: "Where",
    wide: true,
    cell: (item) => (
      <span className="rs-muted">
        {item.detail === null ? "—" : item.kind === "database" ? engineName(item.detail) : item.detail}
      </span>
    ),
  },
  {
    title: "Environment",
    wide: true,
    advanced: true,
    cell: (item) => <span className="rs-muted">{item.environment ?? "Every one"}</span>,
  },
  {
    title: "Last seen",
    wide: true,
    advanced: true,
    cell: (item) => <span className="rs-muted">{item.lastSeen ? seenAgo(item.lastSeen, new Date()) : "—"}</span>,
  },
];

/**
 * Inventory (ADR 0058): every thing Veyra watches, of every kind together, worst first: critical, warning, silent
 * things, then the rest. Each kind is a tile with its count that narrows the list to it; every filter, count, and
 * order comes from the server, and the filters are in the address. Simple lists what needs you and says how many more
 * are fine; Advanced lists every thing, with its environment and when it was last seen.
 */
export function InventoryScreen() {
  const [params] = useSearchParams();
  const { status, time } = useShell();
  const [mode] = useViewMode();
  const simple = mode === "simple" && !params.get("health");
  const query = listQuery(params, time, status.environment, ["kind", "health", "search"]);
  const list = useResourcePages(`${query.key}|${simple ? "simple" : "every"}`, (cursor, signal) => {
    const request = query.request();

    return api.thingList(
      { ...request, filters: simple ? { ...request.filters, health: needsYou } : request.filters, cursor },
      signal,
    );
  });
  const everything = useThingCounts(status.environment).counts;
  const chosen = kinds.find((kind) => kind.id === params.get("kind")) ?? null;
  const counts = list.header;

  // How many more are fine in Simple: every thing of the kind the menu counts, less those that need you. A search
  // narrows the list but not the menu's counts, so then the number is left out.
  const all = everything ? (chosen ? everything[chosen.key] : countAll(everything)) : null;
  const fine = simple && !params.get("search") && all !== null && !list.loading ? Math.max(0, all - list.total) : null;
  // Simple lists what needs you, so its count is the reading; Advanced lists every thing and leaves the line out.
  const needYou = simple && !params.get("search") && !list.loading && list.error === null ? list.total : null;
  const reading = useMemo<InventoryPage | null>(() => (needYou === null ? null : { needYou, fine }), [needYou, fine]);

  useAssistantPage(inventoryAssistant, reading, null);

  return (
    <ResourceScreen
      title={chosen ? `Inventory: ${chosen.label}` : "Inventory"}
      intro="Everything Veyra watches, every kind together, worst first: what needs you, then what went silent, then the rest. Open a thing for its page."
      state={null}
      figures={[
        ...(fine !== null
          ? [
              {
                label: "Need you",
                value: list.total.toLocaleString("en"),
                detail: `${fine.toLocaleString("en")} more ${fine === 1 ? "is" : "are"} fine`,
                tone: list.total > 0 ? ("warn" as const) : undefined,
                help: "Things with an open critical alert or warning, or that went silent. Advice needs nobody. Advanced lists every thing.",
              },
            ]
          : []),
        ...kindFigures(counts, chosen, params),
      ]}
      // Simple lists only what needs you, so it has no health to choose.
      filters={simple ? [] : filters}
      find="Find a thing"
      listName={simple ? "What needs you" : "Every thing"}
      listHelp="Every kind together, worst first: critical, warning, silent things, then the rest, by name. A thing's health comes from its open alerts, as on its page and its pin."
      columns={columns}
      items={list.items}
      keyOf={(item) => `${item.id}|${item.detail ?? ""}`}
      linkOf={(item) => carryTime(thingItemPath(item), params)}
      total={list.total}
      note={
        simple
          ? "Only what needs you; switch to Advanced for every thing."
          : "Hosts and database servers go silent after 5 minutes without telemetry; services after 2 hours."
      }
      more={list.more}
      loading={list.loading}
      error={list.error}
      onMore={list.loadMore}
    />
  );
}

/**
 * The kind tiles: each kind the person may view, with how many hold the other filters, narrowing the list to it; the
 * chosen one widens it again. Only Advanced shows them, so Simple keeps to what needs you.
 *
 * @param counts - Each kind's count under the other filters, or null before the first answer.
 * @param chosen - The kind the address chose, or null for every kind.
 * @param params - The address's query, whose other filters the tiles keep.
 * @returns The figures.
 */
function kindFigures(counts: ThingCounts | null, chosen: Kind | null, params: URLSearchParams): ResourceFigure[] {
  if (!counts) {
    return [];
  }

  return kinds
    .filter((kind) => counts[kind.key] !== null)
    .map((kind) => {
      const next = new URLSearchParams(params);
      const on = chosen?.id === kind.id;

      if (on) {
        next.delete("kind");
      } else {
        next.set("kind", kind.id);
      }

      const search = next.toString();

      return {
        label: kind.label,
        value: (counts[kind.key] ?? 0).toLocaleString("en"),
        detail: on ? "Shown · every kind" : "Show only these",
        help: kind.help,
        to: `/inventory${search ? `?${search}` : ""}`,
        advanced: true,
      };
    });
}
