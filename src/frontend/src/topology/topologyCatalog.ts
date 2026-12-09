import type {
  Topology,
  TopologyCatalog,
  TopologyCriticality,
  TopologyDeclaredEdge,
  TopologyEdge,
  TopologyEdgeKind,
  TopologyGroup,
  TopologyNode,
  TopologyNodeKind,
  TopologyNodeSetting,
  TopologySize,
} from "../api/types";

/*
 * The hand-made part of the topology (ADR 0043, "Managing it by hand"): pure changes to a catalog, each returning a new
 * one so edit mode can keep them on its undo stack, and the map as a catalog would draw it, so every change shows on
 * the map before it is saved.
 */

/** A catalog with nothing in it. */
export const emptyCatalog: TopologyCatalog = { systems: [], nodes: [], edges: [] };

/** The kinds of dependency someone can declare, in the order the dialog offers them, with their words. */
export const declaredKinds: { value: TopologyEdgeKind; label: string }[] = [
  { value: "calls", label: "calls" },
  { value: "reads", label: "reads" },
  { value: "writes", label: "writes" },
  { value: "runs-on", label: "runs on" },
  { value: "feeds", label: "feeds" },
];

/** The criticalities, most first, with their words. */
export const criticalities: { value: TopologyCriticality; label: string }[] = [
  { value: "critical", label: "Critical" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Low" },
];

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

/**
 * The node ID of an outside host or queue someone names in the New dependency dialog, which no telemetry has seen.
 *
 * @param name - The name typed, such as `adyen.com`.
 * @returns Such as `external::adyen.com`.
 */
export function externalId(name: string): string {
  return `external::${name.trim()}`;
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
 * Pins several blocks, each at its own place, as moving a selection does (VEY-169): one change, so one Undo takes back
 * the whole move.
 *
 * @param catalog - The catalog.
 * @param places - Where each block goes, in map units, or null to unpin it, by its node ID.
 * @returns The changed catalog.
 */
export function pinAll(
  catalog: TopologyCatalog,
  places: Map<string, { x: number; y: number } | null>,
): TopologyCatalog {
  return [...places].reduce((now, [id, pinned]) => setNode(now, id, { pinned }), catalog);
}

/** The least and most a block's card may be, in map units, as the server checks them (VEY-169). */
export const cardLimits = { least: { width: 128, height: 62 }, most: { width: 480, height: 240 } } as const;

/**
 * A card's size kept within its limits, whole units.
 *
 * @param size - The size asked for.
 * @returns The size within the limits.
 */
export function keptSize(size: TopologySize): TopologySize {
  const within = (value: number, least: number, most: number) => Math.round(Math.min(most, Math.max(least, value)));

  return {
    width: within(size.width, cardLimits.least.width, cardLimits.most.width),
    height: within(size.height, cardLimits.least.height, cardLimits.most.height),
  };
}

/**
 * Sizes several blocks' cards, each to its own size, as resizing a selection does (VEY-169). A card back at its own
 * size keeps no size, so the catalog says nothing it need not.
 *
 * @param catalog - The catalog.
 * @param sizes - Each block's size, by its node ID.
 * @returns The changed catalog.
 */
export function sizeAll(catalog: TopologyCatalog, sizes: Map<string, TopologySize>): TopologyCatalog {
  return [...sizes].reduce((now, [id, size]) => {
    const kept = keptSize(size);
    const own = kept.width === cardLimits.least.width && kept.height === cardLimits.least.height;

    return setNode(now, id, { size: own ? null : kept });
  }, catalog);
}

/**
 * What is set on one block, or the defaults when nothing is.
 *
 * @param catalog - The catalog.
 * @param id - The block's node ID.
 * @returns Its setting.
 */
export function nodeSetting(catalog: TopologyCatalog, id: string): TopologyNodeSetting {
  return (
    catalog.nodes.find((one) => one.id === id) ?? { id, system: null, criticality: null, pinned: null, hidden: false }
  );
}

/**
 * Whether two edges are the same dependency: the same from, to, and kind, as the server counts repeats. A line the map
 * draws on its own, such as a check watching a service, is never the same as a declared one.
 */
export function sameEdge(
  a: Pick<TopologyEdge, "from" | "to" | "kind">,
  b: Pick<TopologyEdge, "from" | "to" | "kind">,
): boolean {
  return a.from === b.from && a.to === b.to && a.kind === b.kind;
}

/**
 * Adds a declared dependency, or replaces one when `replacing` names it, as editing one does.
 *
 * @param catalog - The catalog.
 * @param edge - The dependency.
 * @param replacing - The dependency it replaces, when it edits one.
 * @returns The changed catalog.
 */
export function putEdge(
  catalog: TopologyCatalog,
  edge: TopologyDeclaredEdge,
  replacing: TopologyDeclaredEdge | null = null,
): TopologyCatalog {
  if (replacing) {
    return { ...catalog, edges: catalog.edges.map((one) => (sameEdge(one, replacing) ? edge : one)) };
  }

  return { ...catalog, edges: [...catalog.edges, edge] };
}

/**
 * Adds a declared dependency from the New dependency dialog. A block nobody has seen yet, which the dependency names
 * for the first time, joins the system of the block that depends on it, so an outside host or queue is drawn with the
 * blocks that use it rather than loose under every system.
 *
 * @param catalog - The catalog.
 * @param edge - The dependency.
 * @param newBlock - Whether `edge.to` names a block that is not on the map yet.
 * @returns The changed catalog.
 */
export function addDependency(
  catalog: TopologyCatalog,
  edge: TopologyDeclaredEdge,
  newBlock: boolean,
): TopologyCatalog {
  const added = putEdge(catalog, edge);
  const system = nodeSetting(catalog, edge.from).system;

  return newBlock && system !== null ? setNode(added, edge.to, { system }) : added;
}

/**
 * Deletes a declared dependency.
 *
 * @param catalog - The catalog.
 * @param edge - The dependency, by from, to, and kind.
 * @returns The changed catalog.
 */
export function removeEdge(
  catalog: TopologyCatalog,
  edge: Pick<TopologyDeclaredEdge, "from" | "to" | "kind">,
): TopologyCatalog {
  return { ...catalog, edges: catalog.edges.filter((one) => !sameEdge(one, edge)) };
}

/**
 * The ID of a host's own block, as a declared "runs on" names it and its criticality is set on (VEY-211).
 *
 * @param name - The host's name.
 * @returns Such as `host::app-01`.
 */
export function hostId(name: string): string {
  return `host::${name}`;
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
 * Groups blocks into a system: into the one with that name when there is one, otherwise into a new one with a new ID.
 *
 * @param catalog - The catalog.
 * @param name - The system's name.
 * @param criticality - Its criticality; for a system that exists, null keeps its own.
 * @param ids - The blocks.
 * @returns The changed catalog and the system's ID.
 */
export function groupInto(
  catalog: TopologyCatalog,
  name: string,
  criticality: TopologyCriticality | null,
  ids: string[],
): { catalog: TopologyCatalog; system: string } {
  const trimmed = name.trim();
  const existing = catalog.systems.find((one) => one.name.toLowerCase() === trimmed.toLowerCase());

  if (existing) {
    const systems = catalog.systems.map((one) =>
      one.id === existing.id && criticality !== null ? { ...one, criticality } : one,
    );

    return { catalog: setNodes({ ...catalog, systems }, ids, { system: existing.id }), system: existing.id };
  }

  // A system keeps its ID for life, and no ID is given to another system after its own was removed (ADR 0046):
  // teams scope by it. A random ID cannot meet one used before; the server refuses one that does.
  const taken = new Set(catalog.systems.map((one) => one.id));
  let id = newSystemId();

  while (taken.has(id)) {
    id = newSystemId();
  }
  const systems = [...catalog.systems, { id, name: trimmed, criticality }];

  return { catalog: setNodes({ ...catalog, systems }, ids, { system: id }), system: id };
}

/**
 * Renames a system or sets its criticality.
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

/** A block only declared edges name: drawn in the data and outside column, with no figures. */
function declaredNode(id: string, row: number): TopologyNode {
  const { kind, environment, name } = parseNodeId(id);

  return {
    id,
    kind,
    name,
    environment,
    host: null,
    column: "data",
    row,
    label: "Declared",
    state: "ok",
    alerts: 0,
    callsPerSecond: null,
    errorRatio: null,
    p95Ms: null,
    href: null,
    system: null,
    criticality: null,
    pinned: null,
    declared: true,
  };
}

/**
 * A declared dependency as the map draws it: dashed, with no figures.
 *
 * @param edge - The dependency.
 * @returns The map's edge.
 */
export function declaredEdge(edge: TopologyDeclaredEdge): TopologyEdge {
  return {
    id: `${edge.from}->${edge.to}#${edge.kind}`,
    from: edge.from,
    to: edge.to,
    kind: edge.kind,
    callsPerSecond: null,
    errorRatio: null,
    p95Ms: null,
    health: "ok",
    source: "declared",
    criticality: edge.criticality,
    note: edge.note,
  };
}

/**
 * The map as a catalog would draw it, as the server does (ADR 0043): what telemetry saw, with each block's system,
 * criticality, and pin from the catalog, hidden blocks left out and listed, the declared dependencies dashed, the
 * blocks only they name added as declared blocks, and a frame for each system. Edit mode draws its copy of the catalog
 * with it before anything is saved.
 *
 * @param map - The map the server answered, with whatever catalog was saved.
 * @param catalog - The catalog to draw it with.
 * @returns The map.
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
  const known = [
    ...seen,
    ...map.hidden.filter((one) => !seenIds.has(one.id)).map((one, index) => shownAgain(one, lastRow + index)),
  ];
  const knownIds = new Set(known.map((node) => node.id));
  const declared: TopologyNode[] = [];

  for (const edge of catalog.edges) {
    for (const id of [edge.from, edge.to]) {
      if (!knownIds.has(id) && !declared.some((node) => node.id === id)) {
        declared.push(declaredNode(id, lastRow + map.hidden.length + declared.length));
      }
    }
  }

  const all = [...known, ...declared];
  const systems = new Set(catalog.systems.map((one) => one.id));
  const nodes = all
    .filter((node) => !hiddenIds.has(node.id))
    .map((node) => {
      const setting = settings.get(node.id);
      const system = setting?.system ?? null;

      return {
        ...node,
        system: system !== null && systems.has(system) ? system : null,
        criticality: setting?.criticality ?? null,
        pinned: setting?.pinned ?? null,
        size: setting?.size ?? null,
      };
    });
  const shown = new Set(nodes.map((node) => node.id));
  const moved = [...map.edges.filter((edge) => edge.source !== "declared"), ...catalog.edges.map(declaredEdge)].map(
    (edge) => ({ ...edge, from: joinedTo.get(edge.from) ?? edge.from, to: joinedTo.get(edge.to) ?? edge.to }),
  );
  const edges = moved
    .filter((edge) => edge.from !== edge.to && shown.has(edge.from) && shown.has(edge.to))
    .filter(
      (edge, index, all) =>
        all.findIndex((one) => one.from === edge.from && one.to === edge.to && one.kind === edge.kind) === index,
    );
  const groups: TopologyGroup[] = [
    ...map.groups
      .filter((group) => group.kind === "host")
      .map((group) => ({
        ...group,
        // A block declared to run on the host joins it, when telemetry puts it on no host (ADR 0068).
        nodeIds: [
          ...group.nodeIds.filter((id) => shown.has(id)),
          ...catalog.edges
            .filter(
              (edge) =>
                edge.kind === "runs-on" &&
                edge.to.toLowerCase() === hostId(group.name).toLowerCase() &&
                shown.has(edge.from) &&
                !group.nodeIds.includes(edge.from) &&
                nodes.find((node) => node.id === edge.from)?.host == null,
            )
            .map((edge) => edge.from),
        ],
        // How much a host matters is set on its own block (VEY-211).
        criticality: settings.get(hostId(group.name))?.criticality ?? null,
      })),
    ...catalog.systems.map((one) => ({
      id: one.id,
      kind: "system" as const,
      name: one.name,
      nodeIds: nodes.filter((node) => node.system === one.id).map((node) => node.id),
      criticality: one.criticality,
    })),
  ];

  return {
    ...map,
    nodes,
    edges,
    groups,
    groupPlaces: catalog.groupPlaces ?? [],
    blockPlaces: catalog.blockPlaces ?? [],
    layout: catalog.layout ?? map.layout,
    hidden: all
      .filter((node) => hiddenIds.has(node.id) && !joinedTo.has(node.id))
      .map((node) => ({ id: node.id, name: node.name, label: node.label })),
  };
}

/**
 * A declared dependency in words, under the dialog's kinds, as the approved mockup says it.
 *
 * @param kind - What the dependency is.
 * @param from - The name of the block that depends.
 * @param to - The name of the block it depends on.
 * @returns Such as "payments-api sends requests to adyen.com".
 */
export function dependencyWords(kind: TopologyEdgeKind, from: string, to: string): string {
  switch (kind) {
    case "reads":
      return `${from} reads data from ${to}`;
    case "writes":
      return `${from} writes data to ${to}`;
    case "runs-on":
      return `${from} runs on ${to}`;
    case "feeds":
      return `${from} feeds ${to}, which takes what it sends`;
    default:
      return `${from} sends requests to ${to}`;
  }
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
 * @param map - The map as shown.
 * @param id - The block's node ID.
 * @returns The blocks it may be joined to, in the map's order.
 */
export function sameAsChoices(map: Topology, id: string): TopologyNode[] {
  const node = map.nodes.find((one) => one.id === id);
  const kinds = node ? (sameAsKinds[node.kind] ?? []) : [];

  return map.nodes.filter((one) => one.id !== id && !one.declared && kinds.includes(one.kind));
}
