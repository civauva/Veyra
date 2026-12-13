import type {
  TopologyMapAddition,
  TopologyMapBlock,
  TopologyMapBlockState,
  TopologyMapDocument,
  TopologyMapLine,
  TopologyMapLineState,
  TopologyMapSummary,
  TopologyMapView,
} from "../api/types";
import { kindOfLink } from "./topologyMapModel";

/*
 * The approved topology page's map (VEY-228) for the unit tests and the end-to-end suite: Internet, DMZ, App tier, and
 * Data tier, with the shop's services and databases linked to the dependency map's blocks and the rest drawn only.
 */

/** A block of the sample map, with the fields most blocks share. */
function block(
  id: string,
  name: string,
  kind: TopologyMapBlock["kind"],
  zone: string,
  x: number,
  y: number,
  link: string | null = null,
): TopologyMapBlock {
  return { id, name, kind, link, zone, x, y, criticality: null, note: null };
}

/** A line of the sample map. */
function line(id: string, from: string, to: string, kind: TopologyMapLine["kind"] = "calls"): TopologyMapLine {
  return { id, from, to, kind, criticality: null, note: null };
}

/** The four zones' height: four rows of cards and their headings. */
const zoneHeight = 586;

/** The sample map as the server keeps it. */
export const productionMap: TopologyMapDocument = {
  id: "production",
  name: "Production platform",
  zones: [
    { id: "internet", name: "Internet", kind: "plain", parent: null, x: 0, y: 0, width: 218, height: zoneHeight },
    { id: "dmz", name: "DMZ", kind: "network", parent: null, x: 264, y: 0, width: 218, height: zoneHeight },
    { id: "app", name: "App tier", kind: "environment", parent: null, x: 528, y: 0, width: 218, height: zoneHeight },
    { id: "data", name: "Data tier", kind: "plain", parent: null, x: 792, y: 0, width: 218, height: zoneHeight },
  ],
  blocks: [
    block("customers", "Customers", "user", "internet", 24, 64),
    block("stripe", "Stripe", "vendor", "internet", 24, 472),
    block("firewall", "Edge firewall", "network", "dmz", 288, 64),
    block("lb", "lb-01", "host", "dmz", 288, 200, "host:production:lb-01"),
    block("web", "shop-web", "service", "app", 552, 64, "service:production:shop-web"),
    {
      ...block("orders", "orders-api", "service", "app", 552, 200, "service:production:orders-api"),
      note: "Takes orders.",
    },
    block("payments", "payments-api", "service", "app", 552, 472, "service:production:payments-api"),
    block("reports", "reports-db", "database", "data", 816, 64, "database:production:reports-db"),
    block("ordersdb", "orders-db", "database", "data", 816, 200, "database:production:orders-db"),
    block("paydb", "payments-db", "database", "data", 816, 472, "database:production:payments-db"),
  ],
  lines: [
    line("l1", "customers", "firewall", "depends"),
    line("l2", "firewall", "lb", "depends"),
    line("l3", "lb", "web"),
    line("l4", "web", "orders"),
    line("l5", "orders", "ordersdb", "reads"),
    line("l6", "orders", "reports", "reads"),
    line("l7", "payments", "paydb", "reads"),
    line("l8", "payments", "stripe"),
  ],
  dismissed: [],
  version: 3,
  savedBy: "Dražan",
  savedAt: "2026-12-02T10:00:00Z",
};

/** How a linked block stands, with no alert and no figures unless given. */
function state(id: string, rest: Partial<TopologyMapBlockState> = {}): TopologyMapBlockState {
  return {
    id,
    state: "ok",
    alerts: 0,
    callsPerSecond: null,
    errorRatio: null,
    p95Ms: null,
    label: null,
    href: null,
    lastSeen: null,
    ...rest,
  };
}

/** What was seen on a line, from the dependency map's line between its two linked blocks. */
function seen(id: string, edge: string | null, rest: Partial<TopologyMapLineState> = {}): TopologyMapLineState {
  return {
    id,
    seen: edge !== null,
    edge,
    callsPerSecond: null,
    errorRatio: null,
    p95Ms: null,
    health: edge === null ? null : "ok",
    ...rest,
  };
}

/** The sample map as its page reads it over the last hour. */
export const productionView: TopologyMapView = {
  map: productionMap,
  blocks: [
    state("customers", { state: "drawn" }),
    state("stripe", { state: "drawn" }),
    state("firewall", { state: "drawn" }),
    state("lb", { label: "Host", href: "/hosts/lb-01" }),
    state("web", {
      label: "Service",
      href: "/services/shop-web?environment=production",
      callsPerSecond: 140,
      errorRatio: 0.004,
      p95Ms: 220,
    }),
    state("orders", {
      state: "critical",
      alerts: 1,
      label: "Service",
      href: "/services/orders-api?environment=production",
      callsPerSecond: 96,
      errorRatio: 0.062,
      p95Ms: 1200,
    }),
    state("payments", {
      label: "Service",
      href: "/services/payments-api?environment=production",
      callsPerSecond: 31,
      errorRatio: 0.001,
      p95Ms: 340,
    }),
    state("reports", {
      state: "quiet",
      label: "PostgreSQL",
      href: "/databases/postgresql/reports-db",
      lastSeen: "2026-12-03T09:00:00Z",
    }),
    state("ordersdb", {
      state: "warning",
      alerts: 1,
      label: "SQL Server",
      href: "/databases/microsoft.sql_server/orders-db",
      callsPerSecond: 12,
      errorRatio: 0.02,
      p95Ms: 85,
    }),
    state("paydb", { label: "PostgreSQL", href: "/databases/postgresql/payments-db", callsPerSecond: 2100 }),
  ],
  lines: [
    seen("l1", null),
    seen("l2", null),
    seen("l3", "host:production:lb-01->service:production:shop-web", { callsPerSecond: 140 }),
    seen("l4", "service:production:shop-web->service:production:orders-api", { callsPerSecond: 96 }),
    seen("l5", "service:production:orders-api->database:production:orders-db", {
      callsPerSecond: 12,
      errorRatio: 0.062,
      p95Ms: 1200,
      health: "failing",
    }),
    seen("l6", null),
    seen("l7", "service:production:payments-api->database:production:payments-db", { callsPerSecond: 31 }),
    seen("l8", null),
  ],
  suggestions: [
    {
      edge: "service:production:payments-api->database:production:orders-db",
      from: "service:production:payments-api",
      to: "database:production:orders-db",
      fromName: "payments-api",
      toName: "orders-db",
      fromBlock: "payments",
      toBlock: "ordersdb",
      kind: "calls",
      callsPerSecond: 12,
    },
    {
      edge: "service:production:shop-web->service:production:catalog-api",
      from: "service:production:shop-web",
      to: "service:production:catalog-api",
      fromName: "shop-web",
      toName: "catalog-api",
      fromBlock: "web",
      toBlock: null,
      kind: "calls",
      callsPerSecond: 44,
    },
  ],
  from: "2026-12-10T09:00:00Z",
  to: "2026-12-10T10:00:00Z",
  matches: [],
};

/**
 * A map's summary, as the list of maps names it.
 *
 * @param map - The map.
 * @returns Its summary.
 */
export function summaryOf(map: TopologyMapDocument): TopologyMapSummary {
  return {
    id: map.id,
    name: map.name,
    zones: map.zones.length,
    blocks: map.blocks.length,
    linked: map.blocks.filter((one) => one.link !== null).length,
    version: map.version,
    savedBy: map.savedBy ?? "",
    savedAt: map.savedAt ?? "",
  };
}

/** What the end-to-end suite's fake server answers. */
export interface MapsAnswer {
  /** The HTTP status. */
  status: number;
  /** The JSON body, or undefined for none. */
  json?: unknown;
}

/** The maps one test has, as it changes them, kept per page so tests never share them. */
const stores = new WeakMap<object, Map<string, TopologyMapDocument>>();

/**
 * What the server would answer under `/api/v1/topology/maps` for the end-to-end suite (e2e/api.ts): the list, one map
 * with how it stands, a new map, a save with the version check, an addition from the dependency map, and a delete. Saved maps are kept for the test's page.
 *
 * @param owner - The test's page, which keeps its own maps.
 * @param method - The request's method.
 * @param path - The request's path.
 * @param body - The request's JSON body, or null.
 * @returns The answer.
 */
export function answerTopologyMaps(owner: object, method: string, path: string, body: unknown): MapsAnswer {
  let maps = stores.get(owner);

  if (!maps) {
    maps = new Map([[productionMap.id, structuredClone(productionMap)]]);
    stores.set(owner, maps);
  }

  const rest = path.slice("/api/v1/topology/maps".length).replace(/^\//, "");
  const id = decodeURIComponent(rest.split("/")[0] ?? "");

  if (!id) {
    if (method === "POST") {
      const name = (body as { name: string }).name.trim();
      const made: TopologyMapDocument = {
        id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        name,
        zones: [],
        blocks: [],
        lines: [],
        dismissed: [],
        version: 1,
        savedBy: "Ana Admin",
        savedAt: new Date().toISOString(),
      };
      maps.set(made.id, made);

      return { status: 201, json: made };
    }

    return { status: 200, json: [...maps.values()].map(summaryOf) };
  }

  const map = maps.get(id);

  if (!map) {
    return { status: 404, json: { title: "There is no such topology map." } };
  }

  if (method === "DELETE") {
    maps.delete(id);

    return { status: 204 };
  }

  if (method === "POST" && rest.endsWith("/add")) {
    const sent = body as TopologyMapAddition;

    if (sent.version !== map.version) {
      return { status: 409, json: { title: "The map changed since you opened it." } };
    }

    // As the server's merge: blocks already linked are skipped, lines join two blocks on the map not yet joined.
    const blocks = [...map.blocks];
    const fresh = sent.blocks.filter((one) => !blocks.some((block) => block.link === one.link));
    fresh.forEach((one, index) =>
      blocks.push({
        id: `added-${blocks.length + index}`,
        name: one.name,
        kind: kindOfLink(one.link),
        link: one.link,
        zone: sent.zone,
        x: one.x,
        y: one.y,
      }),
    );
    const byLink = new Map(blocks.flatMap((block) => (block.link ? [[block.link, block.id] as const] : [])));
    const lines = [...map.lines];
    let added = 0;

    for (const line of sent.lines) {
      const from = byLink.get(line.from);
      const to = byLink.get(line.to);

      if (from && to && from !== to && !lines.some((one) => one.from === from && one.to === to)) {
        lines.push({ id: `added-line-${lines.length}`, from, to, kind: line.kind === "reads" ? "reads" : "calls" });
        added += 1;
      }
    }

    const saved = { ...map, blocks, lines, version: map.version + 1 };
    maps.set(id, saved);

    return {
      status: 200,
      json: { map: saved, blocks: fresh.length, lines: added, already: sent.blocks.length - fresh.length },
    };
  }

  if (method === "PUT") {
    const sent = body as TopologyMapDocument;

    if (sent.version !== map.version) {
      return {
        status: 409,
        json: { title: "The map changed since you opened it. Reload it, and make your change again." },
      };
    }

    const saved = { ...sent, version: map.version + 1, savedBy: "Ana Admin", savedAt: new Date().toISOString() };
    maps.set(id, saved);

    return { status: 200, json: saved };
  }

  return { status: 200, json: viewOf(map) };
}

/**
 * How a kept map stands: the sample's states for the blocks and lines it knows, linked ones it does not as unseen,
 * and the sample's suggestions that the map neither draws nor dismissed.
 *
 * @param map - The map as kept.
 * @returns The view.
 */
export function viewOf(map: TopologyMapDocument): TopologyMapView {
  const blockStates = new Map(productionView.blocks.map((one) => [one.id, one]));
  const lineStates = new Map(productionView.lines.map((one) => [one.id, one]));
  const byLink = new Map(map.blocks.filter((one) => one.link).map((one) => [one.link as string, one.id]));
  const drawn = new Set(map.lines.map((one) => `${one.from}->${one.to}`));

  return {
    ...productionView,
    map,
    blocks: map.blocks.map((one) => blockStates.get(one.id) ?? state(one.id, { state: one.link ? "unseen" : "drawn" })),
    lines: map.lines.map((one) => lineStates.get(one.id) ?? seen(one.id, null)),
    suggestions: productionView.suggestions.filter((one) => {
      const to = one.toBlock ?? byLink.get(one.to) ?? null;

      return (
        map.blocks.some((block) => block.id === one.fromBlock) &&
        !(map.dismissed ?? []).includes(one.edge) &&
        !(to && drawn.has(`${one.fromBlock}->${to}`))
      );
    }),
  };
}
