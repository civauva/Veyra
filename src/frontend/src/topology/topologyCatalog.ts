import type {
  Topology,
  TopologyCatalog,
  TopologyCriticality,
  TopologyGroup,
  TopologyNode,
  TopologyNodeKind,
  TopologyNodeSetting,
} from "../api/types";

/*
 * The settings of the dependency map (ADR 0043, ADR 0078): pure changes to a catalog, each returning a new one, and the
 * map as the server draws it with a catalog, observed only.
 */

/** A catalog with nothing in it. */
export const emptyCatalog: TopologyCatalog = { systems: [], nodes: [], edges: [] };

/** The kinds a node ID may start with. */
const nodeKinds: TopologyNodeKind[] = ["service", "database", "external", "host", "container", "agent", "check"];

/**
 * A node ID's parts: `kind:environment:name`, where the name may itself hold colons, as `localhost:4317` does.
 *
 * @param id - The node ID.
 * @returns Its kind (external when it names no known kind), its environment or null, and its name.
 */
export function parseNodeId(id: string): { kind: TopologyNodeKind; environment: string | null; name: string } {
  const first = id.indexOf(":");
  const second = first < 0 ? -1 : id.indexOf(":", first + 1);

  if (first < 0 || second < 0) {
    return { kind: "external", environment: null, name: id };
  }

  const kind = id.slice(0, first) as TopologyNodeKind;

  return {
    kind: nodeKinds.includes(kind) ? kind : "external",
    environment: id.slice(first + 1, second) || null,
    name: id.slice(second + 1),
  };
}

/** Whether a block's setting says nothing, so the catalog leaves it out. */
function isEmpty(setting: TopologyNodeSetting): boolean {
  return (
    setting.system === null &&
    setting.criticality === null &&
    setting.pinned === null &&
    !setting.hidden &&
    !setting.cityPinned &&
    !setting.sameAs &&
    !setting.size
  );
}

/**
 * Sets some of what is set on one block, adding its entry when it has none and dropping it when nothing is left.
 *
 * @param catalog - The catalog.
 * @param id - The block's node ID.
 * @param change - What to set.
 * @returns The changed catalog.
 */
export function setNode(
  catalog: TopologyCatalog,
  id: string,
  change: Partial<Omit<TopologyNodeSetting, "id">>,
): TopologyCatalog {
  const now = catalog.nodes.find((one) => one.id === id) ?? {
    id,
    system: null,
    criticality: null,
    pinned: null,
    hidden: false,
  };
  const next = { ...now, ...change };
  const others = catalog.nodes.filter((one) => one.id !== id);
  const exists = catalog.nodes.some((one) => one.id === id);
  const nodes = isEmpty(next)
    ? others
    : exists
      ? catalog.nodes.map((one) => (one.id === id ? next : one))
      : [...catalog.nodes, next];

  return { ...catalog, nodes };
}

/**
 * Sets the same on several blocks at once, as Hide and Group do with a selection.
 *
 * @param catalog - The catalog.
 * @param ids - The blocks' node IDs.
 * @param change - What to set on each.
 * @returns The changed catalog.
 */
export function setNodes(
  catalog: TopologyCatalog,
  ids: string[],
  change: Partial<Omit<TopologyNodeSetting, "id">>,
): TopologyCatalog {
  return ids.reduce((now, id) => setNode(now, id, change), catalog);
}

/**
 * A new system's ID, random so it never repeats one a removed system had (ADR 0046).
 *
 * @returns The ID, such as `sys-3f9c2a1b`.
 */
export function newSystemId(): string {
  return `sys-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
}

/**
 * Renames a system, or sets its criticality as stored.
 *
 * @param catalog - The catalog.
 * @param id - The system's ID.
 * @param change - Its new name or criticality.
 * @returns The changed catalog.
 */
export function changeSystem(
  catalog: TopologyCatalog,
  id: string,
  change: { name?: string; criticality?: TopologyCriticality | null },
): TopologyCatalog {
  return {
    ...catalog,
    systems: catalog.systems.map((one) =>
      one.id === id ? { ...one, ...change, name: (change.name ?? one.name).trim() } : one,
    ),
  };
}

/**
 * Removes a system; its blocks stay on the map, in no system.
 *
 * @param catalog - The catalog.
 * @param id - The system's ID.
 * @returns The changed catalog.
 */
export function removeSystem(catalog: TopologyCatalog, id: string): TopologyCatalog {
  const members = catalog.nodes.filter((one) => one.system === id).map((one) => one.id);

  return setNodes({ ...catalog, systems: catalog.systems.filter((one) => one.id !== id) }, members, { system: null });
}

/**
 * A block brought back from the "Hidden" tray before it is saved: the map hid it, so only its name and kind word are
 * known until the map is read again.
 */
function shownAgain(hidden: Topology["hidden"][number], row: number): TopologyNode {
  const { kind, environment } = parseNodeId(hidden.id);

  return {
    id: hidden.id,
    kind,
    name: hidden.name,
    environment,
    host: null,
    column: kind === "service" ? "services" : "data",
    row,
    label: hidden.label,
    state: "ok",
    alerts: 0,
    callsPerSecond: null,
    errorRatio: null,
    p95Ms: null,
    href: null,
    system: null,
    criticality: null,
    pinned: null,
    declared: false,
  };
}

/**
 * The dependency map as the server draws it with a catalog (ADR 0043, ADR 0078): what telemetry saw, observed only.
 * Each block takes its system from the catalog, hidden blocks are left out and listed, a block the same as another is
 * drawn as that one, and each system is a frame. Nothing drawn by hand is drawn: no declared dependencies or the
 * blocks only they name, no criticality, places, or sizes, and the map is always laid out from telemetry.
 *
 * @param map - The map the server answered, with whatever catalog was saved.
 * @param catalog - The catalog to draw it with.
 * @returns The map as the catalog draws it.
 */
export function applyCatalog(map: Topology, catalog: TopologyCatalog): Topology {
  const settings = new Map(catalog.nodes.map((one) => [one.id, one]));
  // A block the same as another is drawn as that one (ADR 0055): it goes, and its lines run to the other.
  const joinedTo = new Map(
    catalog.nodes.flatMap((one) => (one.sameAs && one.sameAs !== one.id ? [[one.id, one.sameAs] as const] : [])),
  );
  const hiddenIds = new Set([...catalog.nodes.filter((one) => one.hidden).map((one) => one.id), ...joinedTo.keys()]);
  const seen = map.nodes.filter((node) => !node.declared);
  const seenIds = new Set(seen.map((node) => node.id));
  const lastRow = Math.max(0, ...map.nodes.map((node) => node.row + 1));
  const all = [
    ...seen,
    ...map.hidden.filter((one) => !seenIds.has(one.id)).map((one, index) => shownAgain(one, lastRow + index)),
  ];
  const systems = new Set(catalog.systems.map((one) => one.id));
  const nodes = all
    .filter((node) => !hiddenIds.has(node.id))
    .map((node) => {
      const system = settings.get(node.id)?.system ?? null;

      return {
        ...node,
        system: system !== null && systems.has(system) ? system : null,
        criticality: null,
        pinned: null,
        size: null,
      };
    });
  const shown = new Set(nodes.map((node) => node.id));
  const edges = map.edges
    .filter((edge) => edge.source !== "declared")
    .map((edge) => ({ ...edge, from: joinedTo.get(edge.from) ?? edge.from, to: joinedTo.get(edge.to) ?? edge.to }))
    .filter((edge) => edge.from !== edge.to && shown.has(edge.from) && shown.has(edge.to))
    .filter(
      (edge, index, kept) =>
        kept.findIndex((one) => one.from === edge.from && one.to === edge.to && one.kind === edge.kind) === index,
    );
  const groups: TopologyGroup[] = [
    ...map.groups
      .filter((group) => group.kind === "host")
      .map((group) => ({ ...group, nodeIds: group.nodeIds.filter((id) => shown.has(id)), criticality: null })),
    ...catalog.systems.map((one) => ({
      id: one.id,
      kind: "system" as const,
      name: one.name,
      nodeIds: nodes.filter((node) => node.system === one.id).map((node) => node.id),
      criticality: null,
    })),
  ];

  return {
    ...map,
    nodes,
    edges,
    groups,
    groupPlaces: [],
    blockPlaces: [],
    layout: "open",
    hidden: all
      .filter((node) => hiddenIds.has(node.id) && !joinedTo.has(node.id))
      .map((node) => ({ id: node.id, name: node.name, label: node.label })),
  };
}

/** The kinds a block of each kind can be the same as (ADR 0055); the others are never another block. */
const sameAsKinds: Partial<Record<TopologyNode["kind"], TopologyNode["kind"][]>> = {
  database: ["database"],
  external: ["service", "external"],
  service: ["service"],
};

/**
 * The blocks a block can be the same as (ADR 0055): a database another database, an HTTP host a service or another
 * host, a service another service; never itself, and never an agent, a host, a container, or a check.
 *
 * @param nodes - The blocks of the map as shown.
 * @param id - The block's node ID.
 * @returns The blocks it may be joined to, in the map's order.
 */
export function sameAsChoices(nodes: TopologyNode[], id: string): TopologyNode[] {
  const node = nodes.find((one) => one.id === id);
  const kinds = node ? (sameAsKinds[node.kind] ?? []) : [];

  return nodes.filter((one) => one.id !== id && !one.declared && kinds.includes(one.kind));
}
