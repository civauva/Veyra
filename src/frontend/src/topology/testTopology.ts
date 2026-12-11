import type { Topology, TopologyCatalog, TopologyEdge, TopologyNode } from "../api/types";
import { applyCatalog } from "./topologyCatalog";

/** A block of the shop, with the fields most blocks share filled in. */
function block(
  kind: TopologyNode["kind"],
  name: string,
  column: TopologyNode["column"],
  row: number,
  rest: Partial<TopologyNode> = {},
): TopologyNode {
  const environment = "production";
  const href =
    kind === "service"
      ? `/services/${name}?environment=${environment}`
      : kind === "host"
        ? `/hosts/${name}`
        : kind === "database"
          ? `/databases/microsoft.sql_server/${name}`
          : null;

  return {
    id: `${kind}:${environment}:${name}`,
    kind,
    name,
    environment,
    host: null,
    column,
    row,
    label: "Service",
    state: "ok",
    alerts: 0,
    callsPerSecond: null,
    errorRatio: null,
    p95Ms: null,
    href,
    system: null,
    criticality: null,
    pinned: null,
    declared: false,
    ...rest,
  };
}

/** A dependency of the shop: calls with their figures, or a runs-on or reads edge. */
function edge(
  from: TopologyNode,
  to: TopologyNode,
  kind: TopologyEdge["kind"] = "calls",
  figures: { rate?: number; errors?: number; p95?: number } = {},
): TopologyEdge {
  const errors = figures.errors ?? null;

  return {
    id: `${from.id}->${to.id}`,
    from: from.id,
    to: to.id,
    kind,
    callsPerSecond: kind === "calls" ? (figures.rate ?? 0) : null,
    errorRatio: kind === "calls" ? errors : null,
    p95Ms: kind === "calls" ? (figures.p95 ?? null) : null,
    health: errors === null || errors < 0.01 ? "ok" : errors >= 0.05 ? "failing" : "degraded",
    source: kind === "calls" ? "traces" : kind === "runs-on" ? "hosts" : "agents",
    criticality: null,
    note: null,
  };
}

const shopWeb = block("service", "shop-web", "entry", 0, {
  label: "Browser app",
  callsPerSecond: 256,
  errorRatio: 0.001,
});
const gateway = block("service", "api-gateway", "entry", 1, {
  label: "Entry",
  host: "edge-01",
  callsPerSecond: 38,
  errorRatio: 0.039,
  p95Ms: 1900,
  state: "warning",
  alerts: 1,
});
const billing = block("service", "billing-worker", "entry", 2, {
  host: "app-02",
  callsPerSecond: 3,
  errorRatio: 0,
  p95Ms: 120,
});
const storefront = block("service", "storefront-api", "services", 0, {
  host: "app-01",
  callsPerSecond: 210,
  errorRatio: 0.001,
  p95Ms: 84,
});
const orders = block("service", "orders-api", "services", 1, {
  host: "app-01",
  callsPerSecond: 84,
  errorRatio: 0.042,
  p95Ms: 1840,
  state: "critical",
  alerts: 1,
});
const catalog = block("service", "catalog-api", "services", 2, {
  host: "app-02",
  callsPerSecond: 180,
  errorRatio: 0,
  p95Ms: 41,
});
const payments = block("service", "payments-api", "services", 3, {
  host: "app-02",
  callsPerSecond: 12,
  errorRatio: 0.021,
  p95Ms: 1800,
  state: "warning",
  alerts: 1,
});
const catalogDb = block("database", "catalog-db", "data", 0, {
  label: "PostgreSQL",
  host: "pg-01",
  callsPerSecond: 400,
  errorRatio: 0,
  p95Ms: 4,
  href: "/databases/postgresql/catalog-db",
});
const stripe = block("external", "api.stripe.com", "data", 1, {
  label: "HTTP host",
  callsPerSecond: 12,
  errorRatio: 0,
  p95Ms: 640,
});
const ordersDb = block("database", "orders-db", "data", 2, {
  label: "SQL Server",
  host: "sql-01",
  callsPerSecond: 143,
  errorRatio: 0.061,
  p95Ms: 1200,
  state: "critical",
  alerts: 1,
});
const agent = block("agent", "agent-sql-01", "data", 3, { label: "Veyra agent", host: "sql-01" });
const app01 = block("host", "app-01", "data", 4, { label: "Host" });
const sql01 = block("host", "sql-01", "data", 5, { label: "Host" });

/** Every block of the shop, by its name. */
export const shopNodes = {
  shopWeb,
  gateway,
  billing,
  storefront,
  orders,
  catalog,
  payments,
  catalogDb,
  stripe,
  ordersDb,
  agent,
  app01,
  sql01,
};

/**
 * A shop's map as telemetry sees it (VEY-125): a browser app and a gateway in front, four services, two databases, a
 * payment provider outside, the agent that reads the SQL Server, and two hosts. orders-api's calls to orders-db are
 * failing and its calls to payments-api degraded. Nothing is set by hand; {@link shopTopology} adds the catalog.
 */
export const shopSeen: Topology = {
  from: "2026-11-30T09:00:00Z",
  to: "2026-11-30T10:00:00Z",
  nodes: Object.values(shopNodes),
  edges: [
    edge(shopWeb, storefront, "calls", { rate: 210, errors: 0.001, p95: 84 }),
    edge(shopWeb, orders, "calls", { rate: 46, errors: 0.004, p95: 210 }),
    edge(gateway, orders, "calls", { rate: 38, errors: 0.039, p95: 1900 }),
    edge(storefront, catalog, "calls", { rate: 180, errors: 0, p95: 41 }),
    edge(orders, payments, "calls", { rate: 12, errors: 0.021, p95: 1800 }),
    edge(orders, ordersDb, "calls", { rate: 140, errors: 0.062, p95: 1200 }),
    edge(payments, stripe, "calls", { rate: 12, errors: 0, p95: 640 }),
    edge(catalog, catalogDb, "calls", { rate: 400, errors: 0, p95: 4 }),
    edge(billing, ordersDb, "calls", { rate: 3, errors: 0, p95: 120 }),
    edge(agent, ordersDb, "reads"),
    edge(storefront, app01, "runs-on"),
    edge(orders, app01, "runs-on"),
    edge(ordersDb, sql01, "runs-on"),
    edge(agent, sql01, "runs-on"),
  ],
  groups: [
    { id: "host:app-01", kind: "host", name: "app-01", nodeIds: [storefront.id, orders.id] },
    { id: "host:app-02", kind: "host", name: "app-02", nodeIds: [catalog.id, payments.id, billing.id] },
    { id: "host:edge-01", kind: "host", name: "edge-01", nodeIds: [gateway.id] },
    { id: "host:pg-01", kind: "host", name: "pg-01", nodeIds: [catalogDb.id] },
    { id: "host:sql-01", kind: "host", name: "sql-01", nodeIds: [ordersDb.id, agent.id] },
  ],
  focus: null,
  summary: { nodes: 13, healthy: 9, degradedEdges: 3, worstEdge: "orders-api → orders-db · 6.2% errors" },
  hidden: [],
  mayEdit: true,
};

/** The ID of the queue only a declared edge names: no telemetry has seen it. */
export const orderEventsId = "external::order-events";

/**
 * The shop's catalog as stored, with what was drawn by hand before topology maps (ADR 0079): the Shop system (critical) and Billing (normal),
 * orders-api, orders-db, and payments-api critical, billing-worker low, and orders-api writing to a queue telemetry
 * cannot see.
 */
export const shopCatalog: TopologyCatalog = {
  systems: [
    { id: "sys-1", name: "Shop", criticality: "critical" },
    { id: "sys-2", name: "Billing", criticality: "normal" },
  ],
  nodes: [
    ...[shopWeb, gateway, storefront, catalog, catalogDb].map((node) => ({
      id: node.id,
      system: "sys-1",
      criticality: null,
      pinned: null,
      hidden: false,
    })),
    ...[orders, ordersDb].map((node) => ({
      id: node.id,
      system: "sys-1",
      criticality: "critical" as const,
      pinned: null,
      hidden: false,
    })),
    { id: payments.id, system: "sys-2", criticality: "critical", pinned: null, hidden: false },
    { id: billing.id, system: "sys-2", criticality: "low", pinned: null, hidden: false },
    { id: stripe.id, system: "sys-2", criticality: null, pinned: null, hidden: false },
    { id: orderEventsId, system: "sys-2", criticality: null, pinned: null, hidden: false },
  ],
  edges: [{ from: orders.id, to: orderEventsId, kind: "writes", criticality: null, note: "Order events for billing" }],
};

/**
 * The shop's map as the server answers it with its catalog: two systems, criticality on four blocks, a declared
 * queue and the dashed edge that names it, and the agent's read. Editors may edit it.
 */
export const shopTopology: Topology = applyCatalog(shopSeen, shopCatalog);

/**
 * What the server answers with `?focus=<id>` (ADR 0043): the block, two hops each way, its blast radius (the callers
 * that would break, followed upstream) and its suspects (what it calls, followed downstream). A host (`host:<name>`)
 * stands for the blocks that run on it (VEY-125); a block asked for without its environment (`kind::name`) is the
 * one block of that kind and name; a focus on nothing the map has is the whole map without a focus.
 *
 * @param map - The whole map.
 * @param id - The focused block's ID, or a host's.
 * @returns The focused answer.
 */
export function focusOf(map: Topology, asked: string): Topology {
  const [kind = "", environment, ...name] = asked.split(":");
  const rest = name.join(":");
  const alike =
    environment === "" && kind !== "host"
      ? map.nodes.filter((node) => node.id === `${kind}:${node.environment ?? ""}:${rest}`)
      : [];
  const id = alike.length === 1 && alike[0] ? alike[0].id : asked;
  const host = id.startsWith("host:") && !map.nodes.some((node) => node.id === id) ? id.slice(5) : null;
  // A system or an environment stands for its blocks (VEY-211).
  const group = map.groups.find((one) => one.id === id && one.kind === "system");
  const inEnvironment = id.startsWith("environment:") ? id.slice("environment:".length) : null;
  const members = group
    ? group.nodeIds
    : inEnvironment !== null
      ? map.nodes.filter((node) => node.environment === inEnvironment).map((node) => node.id)
      : host === null
        ? map.nodes.filter((node) => node.id === id).map((node) => node.id)
        : map.nodes
            .filter(
              (node) =>
                node.kind !== "host" &&
                (node.host === host ||
                  map.edges.some(
                    (one) =>
                      one.kind === "runs-on" &&
                      one.from === node.id &&
                      map.nodes.some((other) => other.id === one.to && other.kind === "host" && other.name === host),
                  )),
            )
            .map((node) => node.id);

  if (members.length === 0) {
    return { ...map, focus: null };
  }

  const follows = map.edges.filter((one) => one.kind !== "runs-on");
  const walk = (next: (id: string) => string[]) => {
    const seen = new Set<string>();
    let wave = members;

    for (let hop = 0; hop < 2; hop += 1) {
      wave = wave.flatMap(next).filter((other) => !members.includes(other) && !seen.has(other));
      wave.forEach((other) => seen.add(other));
    }

    return [...seen];
  };
  const blastRadius = walk((at) => follows.filter((one) => one.to === at).map((one) => one.from));
  const suspects = walk((at) => follows.filter((one) => one.from === at).map((one) => one.to));
  const hosts = map.edges
    .filter((one) => one.kind === "runs-on" && [...members, ...suspects].includes(one.from))
    .map((one) => one.to);
  const kept = new Set([...members, ...blastRadius, ...suspects, ...hosts]);

  return {
    ...map,
    nodes: map.nodes.filter((node) => kept.has(node.id)),
    edges: map.edges.filter((one) => kept.has(one.from) && kept.has(one.to)),
    groups: [],
    focus: { node: id, members, blastRadius, suspects },
  };
}
