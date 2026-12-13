import type {
  City,
  CityBuilding,
  CityDistrict,
  CityDistrictKind,
  CityPoint,
  CityStreet,
  TopologyEdge,
  TopologyFocus,
  TopologyLineKind,
  TopologyMapBlock,
  TopologyMapBlockKind,
  TopologyMapBlockState,
  TopologyMapDocument,
  TopologyMapLineKind,
  TopologyMapView,
  TopologyNode,
  TopologyNodeKind,
  TopologyState,
  TopologyZoneKind,
} from "../api/types";
import { heightOf, widthOf } from "../topomaps/topologyMapModel";
import { unitX, unitY } from "./cityArrangement";

/** The kind of building a block stands as: what the city has a shape for. */
const nodeKinds: Record<TopologyMapBlockKind, TopologyNodeKind> = {
  service: "service",
  database: "database",
  host: "host",
  check: "check",
  outside: "external",
  network: "external",
  user: "external",
  vendor: "external",
  other: "external",
};

/** The kind of district a zone is drawn as. */
const districtKinds: Record<TopologyZoneKind, CityDistrictKind> = {
  environment: "environment",
  system: "system",
  network: "none",
  plain: "none",
};

/** The kind of street a line is: the city draws calls and reads alike. */
const lineKinds: Record<TopologyMapLineKind, TopologyLineKind> = {
  calls: "calls",
  reads: "reads",
  sends: "writes",
  depends: "feeds",
};

/** A block's state as the city colours it: a block with no figures stands calm. */
function stateOf(state: TopologyMapBlockState | undefined): TopologyState {
  switch (state?.state) {
    case "critical":
    case "warning":
    case "ok":
    case "quiet":
      return state.state;
    default:
      return "ok";
  }
}

/** From 2 to 8 floors, as the server's city does: a block without calls is low, a busy one tall, on a log scale. */
function floorsOf(calls: number | null): number {
  return calls === null ? 2 : Math.min(8, Math.max(2, Math.round(1.4 + Math.log10(calls + 1) * 2.1)));
}

/** The share of lit windows: the block's calls against the busiest block's, on a log scale. */
function litOf(calls: number | null, busiest: number): number {
  return calls !== null && busiest > 0 ? 0.15 + (0.75 * Math.log10(calls + 1)) / Math.log10(busiest + 1) : 0.15;
}

/** The point in front of a building's lot, on the street that runs past it. */
function frontOf(building: CityBuilding): CityPoint {
  return { x: building.x + 1, y: building.y + 2.4 };
}

/** A street from one lot to another: out to the front, along, and back in, as the city draws its own. */
function routeBetween(from: CityPoint, to: CityPoint): CityPoint[] {
  const front = Math.max(from.y, to.y);

  return [from, { x: from.x, y: front }, { x: to.x, y: front }, to].filter(
    (point, index, all) => index === 0 || point.x !== all[index - 1]?.x || point.y !== all[index - 1]?.y,
  );
}

/**
 * The node each block stands as in the city: a linked block by what it links to, so the alerts' badges, the drawer,
 * and the way of an alert, which speak of the dependency map's blocks, find it; a block only drawn, or a second block
 * linked to the same thing, by its own ID.
 *
 * @param map - The topology map.
 * @returns Each block's node ID, by the block's ID.
 */
export function cityNodeIds(map: Pick<TopologyMapDocument, "blocks">): Map<string, string> {
  const ids = new Map<string, string>();
  const taken = new Set<string>();

  for (const block of map.blocks) {
    const id = block.link !== null && !taken.has(block.link) ? block.link : block.id;
    taken.add(id);
    ids.set(block.id, id);
  }

  return ids;
}

/**
 * The way to a block from where the users come in, along the map's lines: back from the block over the lines that
 * lead to it, to the nearest block no line leads to, a block of users first.
 *
 * @param map - The topology map.
 * @param to - The block the way ends at.
 * @returns The blocks on the way, from the users to it, or null when no line leads to it.
 */
function wayTo(map: TopologyMapDocument, to: string): string[] | null {
  const into = new Map<string, string[]>();

  for (const line of map.lines) {
    into.set(line.to, [...(into.get(line.to) ?? []), line.from]);
  }

  const kinds = new Map(map.blocks.map((block) => [block.id, block.kind]));
  const before = new Map<string, string>([[to, to]]);
  let ring = [to];
  let entry: string | null = null;

  // Breadth first, so the way is the shortest; among entries at the same distance, users win.
  while (ring.length > 0 && entry === null) {
    const next: string[] = [];

    for (const id of ring) {
      for (const from of into.get(id) ?? []) {
        if (!before.has(from)) {
          before.set(from, id);
          next.push(from);
        }
      }
    }

    const entries = next.filter((id) => (into.get(id) ?? []).length === 0);
    entry = entries.find((id) => kinds.get(id) === "user") ?? entries[0] ?? null;
    ring = next;
  }

  if (entry === null) {
    return null;
  }

  const way = [entry];

  while (way.at(-1) !== to) {
    way.push(before.get(way.at(-1) ?? to) ?? to);
  }

  return way;
}

/**
 * What a focused block or zone stands for, what breaks with it, and what may be the cause: its callers followed up the
 * lines two hops, and what it calls two hops down, as the dependency map says of its own blocks.
 *
 * @param focus - The focused node or zone.
 * @param members - The nodes it stands for: the block alone, or the blocks in the zone.
 * @param edges - The lines, between nodes.
 * @returns The focus.
 */
function focusOf(focus: string, members: string[], edges: TopologyEdge[]): TopologyFocus {
  const hops = (from: (edge: TopologyEdge) => string, to: (edge: TopologyEdge) => string) => {
    const found: string[] = [];
    const known = new Set(members);
    let ring = members;

    for (let hop = 0; hop < 2; hop++) {
      ring = edges.filter((edge) => ring.includes(to(edge)) && !known.has(from(edge))).map(from);
      ring = [...new Set(ring)];
      ring.forEach((id) => known.add(id));
      found.push(...ring);
    }

    return found;
  };

  return {
    node: focus,
    members,
    blastRadius: hops(
      (edge) => edge.from,
      (edge) => edge.to,
    ),
    suspects: hops(
      (edge) => edge.to,
      (edge) => edge.from,
    ),
  };
}

/** The dependency map's node a block stands for in the city: its name, state, figures, and page. */
function nodeOf(block: TopologyMapBlock, id: string, state: TopologyMapBlockState | undefined): TopologyNode {
  return {
    id,
    kind: nodeKinds[block.kind],
    name: block.name,
    environment: null,
    host: null,
    column: "services",
    row: 0,
    label: state?.label ?? block.kind,
    state: stateOf(state),
    alerts: state?.alerts ?? 0,
    callsPerSecond: state?.callsPerSecond ?? null,
    errorRatio: state?.errorRatio ?? null,
    p95Ms: state?.p95Ms ?? null,
    href: state?.href ?? null,
    system: block.zone,
    criticality: block.criticality ?? null,
    pinned: null,
    declared: block.link === null,
    lastSeen: state?.lastSeen ?? null,
  };
}

/**
 * The city of a topology map (ADR 0078): each zone a district and each block a building, at the places the map gives
 * them, so moving one in the city moves it on the map. A linked block stands as tall and as lit as its calls and is
 * coloured by its alerts; a block only drawn stands as a ghost. Each line is a street between its blocks.
 *
 * @param view - The map with what was seen on its blocks and lines in the range.
 * @param path - The node of the chosen alert, whose way from the users the city draws in red, or null.
 * @param focus - The building's node or the district's zone chosen, whose blast radius the city lights, or null.
 * @returns The city to draw, with a model whose nodes are the map's blocks.
 */
export function cityOfMap(view: TopologyMapView, path: string | null = null, focus: string | null = null): City {
  const { map } = view;
  const ids = cityNodeIds(map);
  const idOf = (block: string) => ids.get(block) ?? block;
  const states = new Map(view.blocks.map((state) => [state.id, state]));
  const seen = new Map(view.lines.map((line) => [line.id, line]));
  const nodes = map.blocks.map((block) => nodeOf(block, idOf(block.id), states.get(block.id)));
  const busiest = Math.max(0, ...nodes.map((node) => node.callsPerSecond ?? 0));
  const count = (zone: string, state: TopologyState) =>
    map.blocks.filter((block, index) => block.zone === zone && nodes[index]?.state === state && states.has(block.id))
      .length;
  const counted = (zone: string, state: TopologyMapBlockState["state"]) =>
    map.blocks.filter((block) => block.zone === zone && states.get(block.id)?.state === state).length;

  const districts: CityDistrict[] = map.zones.map((zone) => {
    const criticals = counted(zone.id, "critical");
    const warnings = counted(zone.id, "warning");

    return {
      id: zone.id,
      kind: districtKinds[zone.kind],
      name: zone.name,
      x: zone.x / unitX,
      y: zone.y / unitY,
      width: zone.width / unitX,
      depth: zone.height / unitY,
      street: null,
      criticals,
      warnings,
      calm: count(zone.id, "ok"),
      // A district burns only for a host of its own; a zone is a place on the map, and its buildings burn instead.
      state: null,
      criticality: null,
    };
  });

  const buildings: CityBuilding[] = map.blocks.map((block, index) => {
    const node = nodes[index];
    const state = states.get(block.id);
    const calls = node?.callsPerSecond ?? null;

    return {
      nodeId: idOf(block.id),
      name: block.name,
      kind: nodeKinds[block.kind],
      district: block.zone ?? "",
      lot: index,
      // The lot's corner, so the building stands in the middle of where the card stands.
      x: (block.x + widthOf(block) / 2) / unitX - 1,
      y: (block.y + heightOf(block) / 2) / unitY - 1,
      floors: floorsOf(calls),
      lit: litOf(calls, busiest),
      ghost: block.link === null || state?.state === "drawn" || state?.state === "hidden",
      // Every block stands where the map places it: nothing to say per building.
      pinned: false,
    };
  });

  const placed = new Map(map.blocks.map((block, index) => [block.id, buildings[index]]));
  const edges: TopologyEdge[] = [];
  const streets: CityStreet[] = map.lines.flatMap((line) => {
    const from = placed.get(line.from);
    const to = placed.get(line.to);

    if (!from || !to) {
      return [];
    }

    const state = seen.get(line.id);
    const health = state?.health ?? "ok";

    edges.push({
      id: line.id,
      from: from.nodeId,
      to: to.nodeId,
      kind: lineKinds[line.kind],
      callsPerSecond: state?.callsPerSecond ?? null,
      errorRatio: state?.errorRatio ?? null,
      p95Ms: state?.p95Ms ?? null,
      health,
      source: state?.seen ? "traces" : "declared",
      criticality: line.criticality ?? null,
      note: line.note ?? null,
    });

    return [
      {
        id: line.id,
        kind: from.district === to.district ? "alley" : "street",
        from: from.nodeId,
        to: to.nodeId,
        edges: [line.id],
        callsPerSecond: state?.callsPerSecond ?? null,
        errorRatio: state?.errorRatio ?? null,
        health,
        route: routeBetween(frontOf(from), frontOf(to)),
      },
    ];
  });

  const right = Math.max(0, ...districts.map((one) => one.x + one.width), ...buildings.map((one) => one.x + 3));
  const back = Math.max(0, ...districts.map((one) => one.y + one.depth), ...buildings.map((one) => one.y + 3));
  const focusIn = (chosen: string | null): TopologyFocus | null => {
    if (chosen === null) {
      return null;
    }

    const members = map.zones.some((zone) => zone.id === chosen)
      ? map.blocks.filter((block) => block.zone === chosen).map((block) => idOf(block.id))
      : nodes.some((node) => node.id === chosen)
        ? [chosen]
        : null;

    return members ? focusOf(chosen, members, edges) : null;
  };
  const target = path === null ? undefined : map.blocks.find((block) => idOf(block.id) === path);
  const way = target ? wayTo(map, target.id) : null;
  const pathRoute = way
    ? way.slice(1).flatMap((id, index) => {
        const from = placed.get(way[index] ?? id);
        const to = placed.get(id);
        const route = from && to ? routeBetween(frontOf(from), frontOf(to)) : [];

        return index === 0 ? route : route.slice(1);
      })
    : null;
  const criticals = nodes.filter((node) => node.state === "critical").length;
  const warnings = nodes.filter((node) => node.state === "warning").length;

  return {
    model: {
      from: view.from,
      to: view.to,
      nodes,
      edges,
      groups: map.zones.map((zone) => ({
        id: zone.id,
        // The city is grouped by the map's zones, whatever their kind, so each zone is one of its districts.
        kind: "system",
        name: zone.name,
        nodeIds: map.blocks.filter((block) => block.zone === zone.id).map((block) => idOf(block.id)),
      })),
      focus: focusIn(focus),
      summary: {
        nodes: nodes.length,
        healthy: nodes.filter((node) => node.state === "ok").length,
        degradedEdges: edges.filter((edge) => edge.health !== "ok").length,
        worstEdge: null,
      },
      hidden: [],
      mayEdit: false,
    },
    group: "system",
    districts,
    buildings,
    streets,
    users: null,
    limitX: right,
    width: right,
    depth: back,
    pathRoute: pathRoute && pathRoute.length > 1 ? pathRoute : null,
    criticals,
    warnings,
    calm: nodes.length - criticals - warnings,
  };
}
