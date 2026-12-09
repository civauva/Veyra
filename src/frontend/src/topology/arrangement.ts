import type {
  Topology,
  TopologyBlockPlace,
  TopologyCatalog,
  TopologyEdge,
  TopologyGroupPlace,
  TopologyNode,
} from "../api/types";

/**
 * One arrangement for the map and the city (VEY-224). Every group of a grouping has a box, and every block a place in
 * its group's box. The map draws the boxes as frames and the places as cards. The city draws the same boxes as
 * districts and the same places as buildings. What someone placed is kept per grouping in the catalog; what nobody
 * placed is arranged here, and that never moves what was placed. Pure logic, in map units.
 */

/** How the pictures group their blocks: by the system someone grouped them in, the host they run on, or their environment. */
export type GroupBy = "system" | "host" | "environment";

/** The size of a block's card on the map, in map units. */
export const card = { width: 128, height: 62 } as const;

/** A rectangle in map units. */
export interface Box {
  /** Its left edge. */
  x: number;
  /** Its top edge. */
  y: number;
  /** Its width. */
  width: number;
  /** Its height. */
  height: number;
}

/** The margin around the whole arrangement. */
export const margin = 24;
/** A group's heading, above its first row of cards. */
export const groupHead = 40;
/** A group's padding around its cards. */
export const groupPad = 16;
/** The room between two columns of cards in a group, for an edge's label. */
const gapX = 92;
/** The room between two cards in a column. */
const gapY = 48;
/** The room between two groups. */
const groupGap = 56;
/** How wide a row of groups grows before the next row starts. */
const rowWidth = 1400;
/** The narrowest and lowest a group may be, as the server allows. */
export const leastGroup = { width: 160, height: 120 } as const;

/** What a group of the arrangement is: a group of the grouping, the blocks in none, or the outside. */
export type ArrangedKind = "system" | "host" | "environment" | "none" | "outside";

/** A group with its box. */
export interface ArrangedGroup extends Box {
  /** A system's ID, `host:<name>`, `environment:<name>`, `none`, or `outside`. */
  id: string;
  /** What it is. */
  kind: ArrangedKind;
  /** Its name in both pictures: the system's, the host's, an environment's label, "No system", or "Outside". */
  name: string;
  /** Its blocks' node IDs. */
  members: string[];
  /** Whether someone placed it; otherwise it was arranged. */
  placed: boolean;
}

/** A block with its place. */
export interface ArrangedBlock extends Box {
  /** The block's node ID. */
  id: string;
  /** The ID of the group it stands in. */
  group: string;
  /** Whether someone placed it; otherwise it was arranged. */
  placed: boolean;
}

/** The whole arrangement of one grouping. */
export interface Arrangement {
  /** The grouping. */
  groupBy: GroupBy;
  /** The groups in their order, each with its box. */
  groups: ArrangedGroup[];
  /** Every block arranged, by node ID. */
  blocks: Map<string, ArrangedBlock>;
  /** The right edge of everything, with the margin. */
  width: number;
  /** The bottom edge of everything, with the margin. */
  height: number;
  /**
   * The blocks drawn as new (ADR 0074): on a fixed map that allows new ones, those nobody placed; on an open map, those
   * first seen in the day before the window's end. Never a quiet block.
   */
  fresh: Set<string>;
  /** The blocks seen in the window but left off a fixed map, as nobody placed them (ADR 0074). */
  leftOut: TopologyNode[];
}

/** What {@link arrange} is told besides the model. */
export interface ArrangeOptions {
  /**
   * Whether a host with blocks on it is drawn as its group's frame rather than as a block, as the map draws it by host.
   * The city keeps the host as a building in its own district.
   */
  hostsAsFrames?: boolean;
  /** Blocks drawn on a fixed map though nobody placed them yet: those an Admin is adding (ADR 0074). */
  include?: ReadonlySet<string>;
}

/** How long a block counts as new on an open map after it was first seen (ADR 0074). */
export const newFor = 24 * 60 * 60 * 1000;

/**
 * The size of a block's card: the size someone gave it (VEY-169), or the card's own.
 *
 * @param node - The block.
 * @returns Its card's width and height.
 */
export function cardOf(node: TopologyNode): { width: number; height: number } {
  return node.size ?? card;
}

/**
 * How deep each service sits behind the entry: the longest chain of calls from a service no other service calls. A
 * cycle stops growing after as many rounds as there are services.
 *
 * @param nodes - Every block.
 * @param edges - Every edge.
 * @returns Each service's depth, from 0.
 */
export function serviceDepths(nodes: TopologyNode[], edges: TopologyEdge[]): Map<string, number> {
  const services = nodes.filter((node) => node.column === "services");
  const ids = new Set(services.map((node) => node.id));
  const depth = new Map(services.map((node) => [node.id, 0]));
  const calls = edges.filter(
    (edge) => edge.kind === "calls" && edge.from !== edge.to && ids.has(edge.from) && ids.has(edge.to),
  );

  for (let round = 0; round < services.length; round += 1) {
    let moved = false;

    for (const edge of calls) {
      const next = (depth.get(edge.from) ?? 0) + 1;

      if (next > (depth.get(edge.to) ?? 0) && next < services.length) {
        depth.set(edge.to, next);
        moved = true;
      }
    }

    if (!moved) {
      break;
    }
  }

  return depth;
}

/**
 * The host blocks drawn as frames when the map is grouped by host: those with blocks running on them. A host with
 * nothing on it stays a card, so no block leaves the map.
 *
 * @param map - The map.
 * @returns The IDs of those hosts' blocks, by the host's name.
 */
export function framedHosts(map: Topology): Map<string, string> {
  const withMembers = new Set(
    map.groups.filter((group) => group.kind === "host" && group.nodeIds.length > 0).map((group) => group.name),
  );

  return new Map(
    map.nodes
      .filter((node) => node.kind === "host" && withMembers.has(node.name))
      .map((node) => [node.name, node.id] as const),
  );
}

/**
 * The name of the group of blocks in none, by grouping.
 *
 * @param groupBy - The grouping.
 * @returns "No system", "No host", or "No environment".
 */
export function noneName(groupBy: GroupBy): string {
  return `No ${groupBy}`;
}

/**
 * The group each block stands in under a grouping: a system's ID, `host:<name>`, `environment:<name>`, `outside` for a
 * block outside the estate in no group, or `none`.
 *
 * @param map - The model.
 * @param groupBy - The grouping.
 * @returns The group's ID by node ID.
 */
export function groupsOfBlocks(map: Topology, groupBy: GroupBy): Map<string, string> {
  const systems = new Set(map.groups.filter((group) => group.kind === "system").map((group) => group.id));
  const hostOf = new Map<string, string>();

  for (const group of map.groups.filter((one) => one.kind === "host")) {
    for (const id of group.nodeIds) {
      hostOf.set(id, group.name);
    }
  }

  const hosts = new Set(map.groups.filter((group) => group.kind === "host").map((group) => group.name));

  return new Map(
    map.nodes.map((node) => {
      const outside = node.kind === "external" ? "outside" : "none";

      if (groupBy === "system") {
        return [node.id, node.system !== null && systems.has(node.system) ? node.system : outside];
      }

      if (groupBy === "environment") {
        return [node.id, node.environment ? `environment:${node.environment}` : outside];
      }

      // A host's own block stands in its own group, as the city draws it.
      const host = hostOf.get(node.id) ?? (node.kind === "host" && hosts.has(node.name) ? node.name : node.host);

      return [node.id, host ? `host:${host}` : outside];
    }),
  );
}

/**
 * The groups of a grouping, in the model's order: every system, or the hosts with blocks on them, or each
 * environment; then the blocks in none, then the outside.
 */
function groupsOf(
  map: Topology,
  groupBy: GroupBy,
  membership: Map<string, string>,
  places: Map<string, TopologyGroupPlace>,
): Omit<ArrangedGroup, keyof Box | "placed">[] {
  const membersOf = (id: string) => [...membership].filter(([, group]) => group === id).map(([node]) => node);
  const listed: { id: string; kind: ArrangedKind; name: string }[] = [];

  if (groupBy === "system") {
    listed.push(
      ...map.groups
        .filter((one) => one.kind === "system")
        .map((one) => ({ id: one.id, kind: one.kind, name: one.name })),
    );
  } else if (groupBy === "host") {
    listed.push(
      ...map.groups
        .filter((one) => one.kind === "host" && membersOf(one.id).length > 0)
        .map((one) => ({ id: one.id, kind: one.kind, name: one.name })),
    );
  } else {
    const named = new Set<string>();

    for (const id of [
      ...map.groups.filter((one) => one.kind === "environment").map((one) => one.id),
      ...membership.values(),
    ]) {
      if (id.startsWith("environment:") && !named.has(id)) {
        named.add(id);
        listed.push({ id, kind: "environment", name: places.get(id)?.label ?? id.slice("environment:".length) });
      }
    }
  }

  const tail: { id: string; kind: ArrangedKind; name: string }[] = [
    { id: "none", kind: "none", name: noneName(groupBy) },
    { id: "outside", kind: "outside", name: "Outside" },
  ];

  return [...listed, ...tail.filter((one) => membersOf(one.id).length > 0)].map((one) => ({
    ...one,
    members: membersOf(one.id),
  }));
}

/** Two boxes overlap, with room between them. */
function overlaps(a: Box, b: Box, room = 0): boolean {
  return (
    a.x < b.x + b.width + room &&
    b.x < a.x + a.width + room &&
    a.y < b.y + b.height + room &&
    b.y < a.y + a.height + room
  );
}

/**
 * Arranges a model under a grouping. A group someone placed keeps its box, grown only to hold its blocks; one nobody
 * placed goes in rows below what was placed, in the model's order. Inside a group, a block someone placed keeps its
 * place; one nobody placed stands in its column, entry, then the services by depth, then data and outside, top to
 * bottom in the model's order, below any card already there.
 *
 * @param map - The model, with the catalog's places as `groupPlaces` and `blockPlaces`.
 * @param groupBy - The grouping.
 * @param options - How hosts are drawn.
 * @returns The arrangement.
 */
export function arrange(map: Topology, groupBy: GroupBy, options: ArrangeOptions = {}): Arrangement {
  const framed = options.hostsAsFrames && groupBy === "host" ? new Set(framedHosts(map).values()) : new Set<string>();
  const groupPlaces = new Map(
    (map.groupPlaces ?? []).filter((one) => one.grouping === groupBy).map((one) => [one.id, one]),
  );
  const blockPlaces = new Map(
    (map.blockPlaces ?? []).filter((one) => one.grouping === groupBy).map((one) => [one.id, one]),
  );
  const { shown, fresh, leftOut } = byLayout(
    map,
    map.nodes.filter((node) => !framed.has(node.id)),
    blockPlaces.size > 0 || groupPlaces.size > 0,
    (id) => blockPlaces.has(id) || (options.include?.has(id) ?? false),
  );
  const byId = new Map(shown.map((node) => [node.id, node]));
  const membership = groupsOfBlocks({ ...map, nodes: shown }, groupBy);
  const depths = serviceDepths(shown, map.edges);
  const serviceLevels = [...new Set(depths.values())].sort((a, b) => a - b);
  const levelOf = (node: TopologyNode): number =>
    node.column === "entry"
      ? 0
      : node.column === "services"
        ? 1 + serviceLevels.indexOf(depths.get(node.id) ?? 0)
        : 1 + serviceLevels.length;

  // First each group's blocks, measured from its corner, and the room they take.
  const inner = groupsOf(map, groupBy, membership, groupPlaces).map((group) => {
    const members = group.members.map((id) => byId.get(id)).filter((node): node is TopologyNode => !!node);
    const blocks: ArrangedBlock[] = [];

    for (const node of members) {
      const place = blockPlaces.get(node.id);

      if (place && place.group === group.id) {
        blocks.push({ id: node.id, group: group.id, placed: true, x: place.x, y: place.y, ...cardOf(node) });
      }
    }

    // The rest in columns by level, each column as wide as its widest card. The columns are those of all the group's
    // blocks, so a block put back returns to its own column, not the first free one.
    const loose = members.filter((node) => !blocks.some((one) => one.id === node.id));
    const levels = [...new Set(members.map(levelOf))].sort((a, b) => a - b);
    let x = groupPad;

    for (const level of levels) {
      const column = loose.filter((node) => levelOf(node) === level).sort((a, b) => a.row - b.row);
      let y = groupHead;

      for (const node of column) {
        const size = cardOf(node);
        let spot: Box = { x, y, ...size };

        // Below any card someone placed in the way.
        while (blocks.some((one) => overlaps(one, spot, 8))) {
          spot = { ...spot, y: spot.y + card.height + gapY };
        }

        blocks.push({ id: node.id, group: group.id, placed: false, ...spot });
        y = spot.y + size.height + gapY;
      }

      const all = members.filter((node) => levelOf(node) === level);
      x += Math.max(card.width, ...all.map((node) => cardOf(node).width)) + gapX;
    }

    const width = Math.max(leastGroup.width, ...blocks.map((one) => one.x + one.width + groupPad));
    const height = Math.max(leastGroup.height, ...blocks.map((one) => one.y + one.height + groupPad));

    return { group, blocks, width, height };
  });

  // Then the groups: those placed where they were placed, the others in rows below them.
  const groups: ArrangedGroup[] = [];
  const placedBottom = Math.max(
    margin - groupGap,
    ...inner.flatMap(({ group, height }) => {
      const place = groupPlaces.get(group.id);

      return place ? [place.y + Math.max(place.height, height)] : [];
    }),
  );
  let rowX = margin;
  let rowY = placedBottom + groupGap;
  let rowHeight = 0;

  for (const { group, width, height } of inner) {
    const place = groupPlaces.get(group.id);

    if (place) {
      groups.push({
        ...group,
        placed: true,
        x: place.x,
        y: place.y,
        width: Math.max(place.width, width),
        height: Math.max(place.height, height),
      });
      continue;
    }

    if (rowX > margin && rowX + width > rowWidth) {
      rowX = margin;
      rowY += rowHeight + groupGap;
      rowHeight = 0;
    }

    groups.push({ ...group, placed: false, x: rowX, y: rowY, width, height });
    rowX += width + groupGap;
    rowHeight = Math.max(rowHeight, height);
  }

  const blocks = new Map<string, ArrangedBlock>();

  for (const { group, blocks: inside } of inner) {
    const box = groups.find((one) => one.id === group.id) as ArrangedGroup;

    for (const one of inside) {
      blocks.set(one.id, { ...one, x: box.x + one.x, y: box.y + one.y });
    }
  }

  return {
    groupBy,
    groups,
    blocks,
    width: Math.max(margin * 2 + card.width, ...groups.map((one) => one.x + one.width + margin)),
    height: Math.max(margin * 2 + card.height, ...groups.map((one) => one.y + one.height + margin)),
    fresh,
    leftOut,
  };
}

/**
 * What the map's layout draws (ADR 0074). Once a grouping is arranged, a fixed map draws only what has a place, and
 * counts the blocks seen that have none; a fixed map that allows new ones draws them too, marked new. An open map draws
 * everything and marks what was first seen in the day before the window's end. Quiet blocks are never new, and on a
 * fixed map one without a place is left off without being counted.
 *
 * @param map - The model, with its layout.
 * @param nodes - The blocks that may be drawn.
 * @param arranged - Whether anyone arranged this grouping yet.
 * @param hasPlace - Whether a block has a place, or is being added.
 * @returns The blocks drawn, those drawn as new, and those left off.
 */
function byLayout(
  map: Topology,
  nodes: TopologyNode[],
  arranged: boolean,
  hasPlace: (id: string) => boolean,
): { shown: TopologyNode[]; fresh: Set<string>; leftOut: TopologyNode[] } {
  const layout = map.layout ?? "open";

  if (layout === "open" || !arranged) {
    // A block first seen in the day after the map began remembering was there before; it is not new.
    const since = Math.max(Date.parse(map.to) - newFor, map.seenSince ? Date.parse(map.seenSince) + newFor : -Infinity);
    const fresh =
      layout === "open"
        ? nodes.filter((node) => !node.quiet && node.firstSeen != null && Date.parse(node.firstSeen) > since)
        : [];

    return { shown: nodes, fresh: new Set(fresh.map((node) => node.id)), leftOut: [] };
  }

  const unplaced = nodes.filter((node) => !hasPlace(node.id));

  if (layout === "fixed-new") {
    return {
      shown: nodes.filter((node) => hasPlace(node.id) || !node.quiet),
      fresh: new Set(unplaced.filter((node) => !node.quiet).map((node) => node.id)),
      leftOut: [],
    };
  }

  return {
    shown: nodes.filter((node) => hasPlace(node.id)),
    fresh: new Set(),
    leftOut: unplaced.filter((node) => !node.quiet),
  };
}

/** A place on the map, in map units. */
export interface Point {
  /** From the left. */
  x: number;
  /** From the top. */
  y: number;
}

/** What one edit changes in an arrangement; whatever it leaves out stays where it stands. */
export interface Rearrangement {
  /** Groups moved or resized, each to its new box, by the group's ID. */
  groups?: Map<string, Box>;
  /** Blocks moved, each to where its card's corner now stands on the map, or null to put it back in its column. */
  blocks?: Map<string, Point | null>;
  /** Groups renamed, an environment's label or null for its own name, by the group's ID. */
  labels?: Map<string, string | null>;
}

/**
 * Writes an edit of the arrangement into the catalog's copy (VEY-224). The first edit of a grouping places every group
 * and block where it stands, so moving one never moves the rest. A block keeps its place from its group's corner, never
 * above its heading or left of its padding; a group grows to hold its blocks and never goes past the map's top or left
 * edge. Other groupings' places are kept.
 *
 * @param catalog - The edit copy of the catalog.
 * @param arrangement - The arrangement as it stands, before the edit.
 * @param change - What the edit moves, resizes, or renames.
 * @returns The changed copy.
 */
export function rearrange(catalog: TopologyCatalog, arrangement: Arrangement, change: Rearrangement): TopologyCatalog {
  const grouping = arrangement.groupBy;
  const labels = new Map(
    (catalog.groupPlaces ?? []).filter((one) => one.grouping === grouping).map((one) => [one.id, one.label]),
  );
  const boxes = new Map(arrangement.groups.map((group) => [group.id, group as Box]));
  const blockPlaces: TopologyBlockPlace[] = [];

  for (const block of arrangement.blocks.values()) {
    const moved = change.blocks?.get(block.id);
    const box = boxes.get(block.group);

    if (moved === null || !box) {
      continue;
    }

    const at = moved ?? block;
    blockPlaces.push({
      grouping,
      id: block.id,
      group: block.group,
      x: Math.round(Math.max(groupPad, at.x - box.x)),
      y: Math.round(Math.max(groupHead, at.y - box.y)),
    });
  }

  const groupPlaces: TopologyGroupPlace[] = arrangement.groups.map((group) => {
    const box = change.groups?.get(group.id) ?? group;
    const inside = blockPlaces.filter((one) => one.group === group.id);
    const size = (id: string) => arrangement.blocks.get(id) ?? card;
    const label = change.labels?.has(group.id) ? (change.labels.get(group.id) ?? null) : (labels.get(group.id) ?? null);

    return {
      grouping,
      id: group.id,
      x: Math.round(Math.max(0, box.x)),
      y: Math.round(Math.max(0, box.y)),
      width: Math.round(
        Math.max(leastGroup.width, box.width, ...inside.map((one) => one.x + size(one.id).width + groupPad)),
      ),
      height: Math.round(
        Math.max(leastGroup.height, box.height, ...inside.map((one) => one.y + size(one.id).height + groupPad)),
      ),
      label: group.kind === "environment" && label?.trim() ? label.trim() : null,
    };
  });

  return {
    ...catalog,
    groupPlaces: [...(catalog.groupPlaces ?? []).filter((one) => one.grouping !== grouping), ...groupPlaces],
    blockPlaces: [...(catalog.blockPlaces ?? []).filter((one) => one.grouping !== grouping), ...blockPlaces],
  };
}

/**
 * Forgets every place of a grouping, so the pictures arrange it again from the start.
 *
 * @param catalog - The edit copy of the catalog.
 * @param groupBy - The grouping.
 * @returns The changed copy.
 */
export function forgetArrangement(catalog: TopologyCatalog, groupBy: GroupBy): TopologyCatalog {
  return {
    ...catalog,
    groupPlaces: (catalog.groupPlaces ?? []).filter((one) => one.grouping !== groupBy),
    blockPlaces: (catalog.blockPlaces ?? []).filter((one) => one.grouping !== groupBy),
  };
}

/**
 * The smallest a group's box may be: its blocks, its heading, and its padding.
 *
 * @param arrangement - The arrangement.
 * @param id - The group's ID.
 * @returns Its least width and height.
 */
export function leastBoxOf(arrangement: Arrangement, id: string): { width: number; height: number } {
  const group = arrangement.groups.find((one) => one.id === id);
  const inside = [...arrangement.blocks.values()].filter((one) => one.group === id);

  return {
    width: Math.max(leastGroup.width, ...inside.map((one) => one.x - (group?.x ?? 0) + one.width + groupPad)),
    height: Math.max(leastGroup.height, ...inside.map((one) => one.y - (group?.y ?? 0) + one.height + groupPad)),
  };
}
