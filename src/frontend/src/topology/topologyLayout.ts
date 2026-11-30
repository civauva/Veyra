import type { Topology, TopologyCriticality, TopologyEdge, TopologyNode } from "../api/types";
import { edgeLabel, textWidth } from "./topologyFormat";

/** How the map frames its blocks: by the system someone grouped them in, the host they run on, or their environment. */
export type GroupBy = "system" | "host" | "environment";

/** The size of a block's card on the map, in the SVG's units. */
export const card = { width: 128, height: 62 } as const;

/** From one column of cards to the next: a card and the room for an edge's label. */
const pitchX = 220;
/** From one card to the next in a column: a card, a frame's heading, and a lane for long edges. */
const pitchY = 118;
/** The margin around the map. */
export const margin = 24;
/** The top of the first card, under the column headings and a frame's heading. */
const firstTop = 84;
/** The baseline of the column headings. */
const headY = 34;
/** A frame's heading above its first card, and its padding around the cards. */
const frameHead = 26;
const framePad = 8;
/** The room between one system's frame and the next band's heading. */
const bandGap = 40;

/** A rectangle in the SVG's units. */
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

/** A block placed on the map. */
export interface PlacedNode extends Box {
  /** The block. */
  node: TopologyNode;
  /** Its column of cards, left to right, from 0. */
  level: number;
  /** Its place in that column, top to bottom, from 0. */
  slot: number;
}

/** A dashed frame around the blocks of one host or environment in one column, or of one system across the map. */
export interface PlacedFrame extends Box {
  /** Unique on the map. */
  key: string;
  /** The host's, environment's, or system's name, or "outside". */
  label: string;
  /** The words after it: "host", "no host", "environment", or a system's count of blocks. */
  sub: string;
  /** Its picture: a host, the world outside, layers for an environment, or a group for a system. */
  icon: "host" | "globe" | "layers" | "group";
  /** The ID of the host's own block, which its heading selects, or null. */
  hostId: string | null;
  /** The ID of the system it frames, which its heading selects in edit mode, or null. */
  systemId: string | null;
  /** A system's criticality, shown as a chip beside its name, or null. */
  criticality: TopologyCriticality | null;
  /** The IDs of the blocks inside it. */
  members: string[];
}

/** Where an edge's label sits. */
export interface EdgeLabelPlace {
  /** Its centre, left to right. */
  x: number;
  /** Its centre, top to bottom. */
  y: number;
}

/** An edge drawn on the map. */
export interface PlacedEdge {
  /** The dependency. */
  edge: TopologyEdge;
  /** The SVG path from the block that depends to the block it depends on. */
  path: string;
  /** Where its label goes. */
  label: EdgeLabelPlace;
  /** For an edge that runs in the lane between two rows: where the lane's straight part starts and ends. */
  lane?: { from: number; to: number };
}

/** A column heading, such as "Services · 5". */
export interface ColumnHead {
  /** Unique on the map. */
  key: string;
  /** The words, without the count. */
  text: string;
  /** How many blocks the column shows. */
  count: number;
  /** Its left edge. */
  x: number;
  /** Its baseline. */
  y: number;
}

/** The whole map laid out, in the SVG's units. */
export interface MapLayout {
  /** The map's width. */
  width: number;
  /** The map's height. */
  height: number;
  /** The blocks drawn as cards. */
  nodes: PlacedNode[];
  /** The frames behind them. */
  frames: PlacedFrame[];
  /** The edges between them. */
  edges: PlacedEdge[];
  /** The column headings. */
  heads: ColumnHead[];
}

/**
 * How deep each service sits behind the entry: the longest chain of calls from a service no other service calls. The
 * server puts services in one column ordered by that path (ADR 0043); the map splits it back into columns, so a call
 * runs left to right as in the approved map. A cycle stops growing after as many rounds as there are services.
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

/** The frame a block belongs to, by its key, label, and picture; null for none. */
function frameOf(
  node: TopologyNode,
  groupBy: GroupBy,
  hostOf: Map<string, string>,
): { key: string; label: string; sub: string; icon: PlacedFrame["icon"] } | null {
  if (groupBy === "system") {
    return null;
  }

  if (groupBy === "environment") {
    const name = node.environment ?? "no environment";

    return { key: `env:${name}`, label: name, sub: node.environment ? "environment" : "", icon: "layers" };
  }

  const host = hostOf.get(node.id) ?? node.host;

  if (host) {
    return { key: `host:${host}`, label: host, sub: "host", icon: "host" };
  }

  return node.kind === "external" ? { key: "outside", label: "outside", sub: "no host", icon: "globe" } : null;
}

/**
 * Lays out the map from the server's columns and rows: entry on the left, the services by their depth, then data and
 * outside, each column top to bottom in the server's order. By host or environment, the blocks of one host or
 * environment stay together in a column and a frame is drawn around them; by system, each system is a band across the
 * columns with its frame. Runs-on edges are drawn by environment only: by host the frames say it, by system the host's
 * card does. Pinned blocks go where someone pinned them.
 *
 * @param map - The map the server answered.
 * @param groupBy - How to frame the blocks.
 * @returns Where everything goes.
 */
export function layoutMap(map: Topology, groupBy: GroupBy): MapLayout {
  const framed = groupBy === "host" ? framedHosts(map) : new Map<string, string>();
  const asFrames = new Set(framed.values());
  const shown = map.nodes.filter((node) => !asFrames.has(node.id));
  const depths = serviceDepths(shown, map.edges);
  const hostOf = new Map<string, string>();

  for (const group of map.groups.filter((one) => one.kind === "host")) {
    for (const id of group.nodeIds) {
      hostOf.set(id, group.name);
    }
  }

  // The columns in use: entry, each depth of services, then data and outside.
  const serviceLevels = [...new Set(depths.values())].sort((a, b) => a - b);
  const hasEntry = shown.some((node) => node.column === "entry");
  const hasData = shown.some((node) => node.column === "data");
  const levelOf = (node: TopologyNode): number => {
    const base = hasEntry ? 1 : 0;

    if (node.column === "entry") {
      return 0;
    }

    if (node.column === "services") {
      return base + serviceLevels.indexOf(depths.get(node.id) ?? 0);
    }

    return base + serviceLevels.length;
  };
  const levels = (hasEntry ? 1 : 0) + serviceLevels.length + (hasData ? 1 : 0);
  const byLevel = Array.from({ length: levels }, () => [] as TopologyNode[]);

  for (const node of shown) {
    byLevel[levelOf(node)]?.push(node);
  }

  const nodes: PlacedNode[] = [];
  const frames: PlacedFrame[] = [];
  let bottom: number;

  if (groupBy === "system") {
    // The blocks with a line on the map by system, where runs-on lines are not drawn.
    const ids = new Set(shown.map((node) => node.id));
    const lined = new Set(
      map.edges
        .filter((edge) => edge.kind !== "runs-on" && ids.has(edge.from) && ids.has(edge.to))
        .flatMap((edge) => [edge.from, edge.to]),
    );
    bottom = placeBySystem(map, shown, levelOf, levels, lined, nodes, frames);
  } else {
    byLevel.forEach((column, level) => {
      // A frame's blocks stay together, where its first block falls in the server's order.
      const firstRow = new Map<string, number>();

      for (const node of column) {
        const key = frameOf(node, groupBy, hostOf)?.key ?? `node:${node.id}`;
        firstRow.set(key, Math.min(firstRow.get(key) ?? Infinity, node.row));
      }

      const keyOf = (node: TopologyNode) => frameOf(node, groupBy, hostOf)?.key ?? `node:${node.id}`;
      const ordered = [...column].sort(
        (a, b) =>
          (firstRow.get(keyOf(a)) ?? 0) - (firstRow.get(keyOf(b)) ?? 0) ||
          keyOf(a).localeCompare(keyOf(b)) ||
          a.row - b.row,
      );
      const x = margin + level * pitchX;

      ordered.forEach((node, slot) => {
        nodes.push({ node, level, slot, x, y: firstTop + slot * pitchY, width: card.width, height: card.height });
      });

      // One frame for each run of blocks with the same host or environment.
      let start = 0;

      while (start < ordered.length) {
        const first = ordered[start] as TopologyNode;
        const frame = frameOf(first, groupBy, hostOf);
        let end = start;

        while (
          end + 1 < ordered.length &&
          frameOf(ordered[end + 1] as TopologyNode, groupBy, hostOf)?.key === frame?.key
        ) {
          end += 1;
        }

        if (frame) {
          const top = firstTop + start * pitchY - frameHead - framePad;
          const bottom = firstTop + end * pitchY + card.height + framePad;
          frames.push({
            ...frame,
            key: `${frame.key}#${level}`,
            hostId: framed.get(frame.label) ?? null,
            systemId: null,
            criticality: null,
            members: ordered.slice(start, end + 1).map((one) => one.id),
            x: x - framePad,
            y: top,
            width: card.width + framePad * 2,
            height: bottom - top,
          });
        }

        start = end + 1;
      }
    });

    const tallest = Math.max(1, ...byLevel.map((column) => column.length));
    bottom = firstTop + tallest * pitchY - (pitchY - card.height);
  }

  const heads: ColumnHead[] = [];
  const count = (column: TopologyNode["column"]) => shown.filter((node) => node.column === column).length;

  if (hasEntry) {
    heads.push({ key: "entry", text: "Entry", count: count("entry"), x: margin, y: headY });
  }

  if (serviceLevels.length > 0) {
    heads.push({
      key: "services",
      text: "Services",
      count: count("services"),
      x: margin + (hasEntry ? pitchX : 0),
      y: headY,
    });
  }

  if (hasData) {
    heads.push({
      key: "data",
      text: "Data & outside",
      count: count("data"),
      x: margin + (levels - 1) * pitchX,
      y: headY,
    });
  }

  pinBlocks(nodes, frames);

  // By host the frames say what runs where, and by system each host's card says how many blocks run on it.
  const edges = routeEdges(
    nodes,
    map.edges.filter((edge) => !(groupBy !== "environment" && edge.kind === "runs-on")),
  );
  spreadLabels(edges);
  const right = Math.max(
    0,
    ...nodes.map((one) => one.x + one.width),
    ...frames.map((one) => one.x + one.width),
    // A label bowing out to the right of the last column stays inside the map.
    ...edges.map((one) => one.label.x + labelWidth(one) / 2),
  );
  const lowest = Math.max(
    bottom,
    ...nodes.map((one) => one.y + one.height),
    ...frames.map((one) => one.y + one.height),
  );

  return {
    width: Math.max(margin * 2 + Math.max(1, levels) * pitchX - (pitchX - card.width), right + margin),
    height: lowest + margin,
    nodes,
    frames,
    edges,
    heads,
  };
}

/** About how wide an edge's label is drawn, as its pill sizes itself. */
function labelWidth(placed: PlacedEdge): number {
  const text = edgeLabel(placed.edge);

  return text ? textWidth(text, 11) + 16 : 0;
}

/**
 * Moves the labels of edges in a lane along the lane when they would cover another edge's label: two edges centred
 * between the same two columns, one in a lane and one between neighbours, otherwise put their labels on each other.
 * The labels of other edges stay where they are, and each lane label stays as near its lane's middle as it can.
 *
 * @param edges - The routed edges; their labels are moved in place.
 */
export function spreadLabels(edges: PlacedEdge[]): void {
  const taken: Box[] = [];
  const boxAt = (placed: PlacedEdge, x: number): Box => {
    const width = labelWidth(placed);

    return { x: x - width / 2 - 4, y: placed.label.y - 13, width: width + 8, height: 26 };
  };
  const overlaps = (a: Box, b: Box) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

  for (const placed of edges.filter((one) => !one.lane && labelWidth(one) > 0)) {
    taken.push(boxAt(placed, placed.label.x));
  }

  for (const placed of edges.filter((one) => one.lane && labelWidth(one) > 0)) {
    const lane = placed.lane as { from: number; to: number };
    const half = labelWidth(placed) / 2;
    const middle = placed.label.x;
    const places = [middle];

    for (let x = lane.from + half; x <= lane.to - half; x += 12) {
      places.push(x);
    }

    places.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    const x = places.find((one) => !taken.some((box) => overlaps(box, boxAt(placed, one)))) ?? middle;
    placed.label = { x, y: placed.label.y };
    taken.push(boxAt(placed, x));
  }
}

/**
 * Lays the blocks out in bands, one for each system in the map's order and then one for the blocks in no system, left
 * loose without a frame. Each band keeps the columns, so a system reads as a row of the map with a frame across it, as
 * the approved edit mode draws it. A system with no block yet keeps a frame of one row, so it can still be selected.
 * Blocks with a line on the map keep their columns; those without one fill the free cells of their band.
 *
 * @returns The bottom of the last band's cards.
 */
function placeBySystem(
  map: Topology,
  shown: TopologyNode[],
  levelOf: (node: TopologyNode) => number,
  levels: number,
  lined: Set<string>,
  nodes: PlacedNode[],
  frames: PlacedFrame[],
): number {
  const systems = map.groups.filter((group) => group.kind === "system");
  const ids = new Set(systems.map((group) => group.id));
  const bands = [
    ...systems.map((system) => ({ system, members: shown.filter((node) => node.system === system.id) })),
    { system: null, members: shown.filter((node) => node.system === null || !ids.has(node.system)) },
  ];
  const width = Math.max(1, levels) * pitchX - (pitchX - card.width) + framePad * 2;
  let top = firstTop;
  let firstSlot = 0;
  let bottom = firstTop;

  for (const band of bands) {
    if (band.system === null && band.members.length === 0) {
      continue;
    }

    const byLevel = Array.from({ length: Math.max(1, levels) }, () => [] as TopologyNode[]);

    for (const node of band.members.filter((one) => lined.has(one.id))) {
      byLevel[levelOf(node)]?.push(node);
    }

    // A block with a line keeps its column, top to bottom in the server's order.
    const cells: { node: TopologyNode; level: number; row: number }[] = byLevel.flatMap((column, level) =>
      [...column].sort((a, b) => a.row - b.row).map((node, row) => ({ node, level, row })),
    );
    const taken = new Set(cells.map((cell) => `${cell.level}:${cell.row}`));

    // A block with no line on the map, such as a host by system, takes the free cell in the earliest row nearest its
    // own column, instead of stacking under the others in that column and making the map tall (VEY-138).
    for (const node of band.members.filter((one) => !lined.has(one.id)).sort((a, b) => a.row - b.row)) {
      const own = levelOf(node);
      let best: { level: number; row: number } | null = null;

      for (let row = 0; best === null; row += 1) {
        for (let level = 0; level < byLevel.length; level += 1) {
          if (
            !taken.has(`${level}:${row}`) &&
            (best === null || Math.abs(level - own) < Math.abs(best.level - own))
          ) {
            best = { level, row };
          }
        }
      }

      taken.add(`${best.level}:${best.row}`);
      cells.push({ node, ...best });
    }

    const rows = Math.max(1, ...cells.map((cell) => cell.row + 1));

    for (const { node, level, row } of cells) {
      nodes.push({
        node,
        level,
        slot: firstSlot + row,
        x: margin + level * pitchX,
        y: top + row * pitchY,
        width: card.width,
        height: card.height,
      });
    }

    bottom = top + (rows - 1) * pitchY + card.height;

    if (band.system) {
      const count = band.members.length;
      const frameTop = top - frameHead - framePad;
      frames.push({
        key: `system:${band.system.id}`,
        label: band.system.name,
        sub: `${count} ${count === 1 ? "block" : "blocks"}`,
        icon: "group",
        hostId: null,
        systemId: band.system.id,
        criticality: band.system.criticality ?? null,
        members: band.members.map((node) => node.id),
        x: margin - framePad,
        y: frameTop,
        width,
        height: bottom + framePad - frameTop,
      });
    }

    top = bottom + framePad + bandGap + frameHead + framePad;
    // A gap of one slot between bands, so a block's last row and the next band's first are not taken as neighbours.
    firstSlot += rows + 1;
  }

  return bottom;
}

/**
 * Moves the pinned blocks to where someone pinned them, in map units, and stretches each frame over its blocks, so a
 * block pinned away from its system stays inside the system's frame. A pinned block's column and row are taken from
 * its place, so its edges still leave and enter by the sides that face their other ends.
 */
function pinBlocks(nodes: PlacedNode[], frames: PlacedFrame[]): void {
  const pinned = new Set<string>();

  for (const placed of nodes) {
    const pin = placed.node.pinned;

    if (pin) {
      placed.x = pin.x;
      placed.y = pin.y;
      placed.level = Math.max(0, Math.round((pin.x - margin) / pitchX));
      placed.slot = Math.max(0, Math.round((pin.y - firstTop) / pitchY));
      pinned.add(placed.node.id);
    }
  }

  if (pinned.size === 0) {
    return;
  }

  const at = new Map(nodes.map((one) => [one.node.id, one]));

  for (const frame of frames.filter((one) => one.members.some((id) => pinned.has(id)))) {
    const boxes = frame.members.flatMap((id) => {
      const placed = at.get(id);

      return placed
        ? [
            {
              left: placed.x - framePad,
              top: placed.y - frameHead - framePad,
              right: placed.x + placed.width + framePad,
              bottom: placed.y + placed.height + framePad,
            },
          ]
        : [];
    });
    // A system keeps its band across the map; a host's or environment's frame follows its blocks.
    const kept =
      frame.systemId !== null
        ? [{ left: frame.x, top: frame.y, right: frame.x + frame.width, bottom: frame.y + frame.height }]
        : [];
    const all = [...kept, ...boxes];
    const left = Math.min(...all.map((one) => one.left));
    const top = Math.min(...all.map((one) => one.top));
    frame.x = left;
    frame.y = top;
    frame.width = Math.max(...all.map((one) => one.right)) - left;
    frame.height = Math.max(...all.map((one) => one.bottom)) - top;
  }
}

/** Which side of a card an edge leaves or enters by. */
type Side = "left" | "right" | "top" | "bottom";

/**
 * Draws the edges between placed cards. An edge leaves the right side of the block that depends and enters the left
 * side of the one it depends on; a block's several edges spread over its side, ordered by where they lead, so they do
 * not cross at the card. An edge across more than one column runs in the lane between two rows of cards, so it does
 * not cut through the cards between; an edge within a column runs down, or bows out to the right past the cards between.
 *
 * @param placed - The cards.
 * @param all - The edges to draw; those with a block not on the map are left out.
 * @returns The edges with their paths and label places.
 */
export function routeEdges(placed: PlacedNode[], all: TopologyEdge[]): PlacedEdge[] {
  const at = new Map(placed.map((one) => [one.node.id, one]));
  const drawn = all.filter((edge) => edge.from !== edge.to && at.has(edge.from) && at.has(edge.to));
  const sides = new Map<string, { from: Side; to: Side }>();
  const ports = new Map<string, { edge: string; other: number }[]>();
  const port = (id: string, side: Side, edge: string, other: number) => {
    const key = `${id}#${side}`;
    ports.set(key, [...(ports.get(key) ?? []), { edge, other }]);
  };

  for (const edge of drawn) {
    const from = at.get(edge.from) as PlacedNode;
    const to = at.get(edge.to) as PlacedNode;
    let side: { from: Side; to: Side };

    if (from.level < to.level) {
      side = { from: "right", to: "left" };
    } else if (from.level > to.level) {
      side = { from: "left", to: "right" };
    } else if (Math.abs(from.slot - to.slot) === 1) {
      side = from.slot < to.slot ? { from: "bottom", to: "top" } : { from: "top", to: "bottom" };
    } else {
      side = { from: "right", to: "right" };
    }

    sides.set(edge.id, side);
    const vertical = side.from === "top" || side.from === "bottom";
    port(edge.from, side.from, edge.id, vertical ? to.x : to.y);
    port(edge.to, side.to, edge.id, vertical ? from.x : from.y);
  }

  // Each port's place along its side, spread and ordered by where the other end is.
  const offsets = new Map<string, number>();

  for (const [key, list] of ports) {
    const side = key.slice(key.lastIndexOf("#") + 1) as Side;
    const box = at.get(key.slice(0, key.lastIndexOf("#")));
    const length = side === "left" || side === "right" ? (box?.height ?? card.height) : (box?.width ?? card.width);
    const inset = side === "left" || side === "right" ? 14 : 24;
    const sorted = [...list].sort((a, b) => a.other - b.other);

    sorted.forEach((one, index) => {
      const offset = sorted.length === 1 ? length / 2 : inset + (index * (length - inset * 2)) / (sorted.length - 1);
      offsets.set(`${key}#${one.edge}`, offset);
    });
  }

  const point = (box: PlacedNode, side: Side, edge: string): [number, number] => {
    const offset = offsets.get(`${box.node.id}#${side}#${edge}`) ?? 0;

    switch (side) {
      case "left":
        return [box.x, box.y + offset];
      case "right":
        return [box.x + box.width, box.y + offset];
      case "top":
        return [box.x + offset, box.y];
      default:
        return [box.x + offset, box.y + box.height];
    }
  };

  return drawn.map((edge) => {
    const from = at.get(edge.from) as PlacedNode;
    const to = at.get(edge.to) as PlacedNode;
    const side = sides.get(edge.id) as { from: Side; to: Side };
    const [x1, y1] = point(from, side.from, edge.id);
    const [x2, y2] = point(to, side.to, edge.id);

    if (side.from === "top" || side.from === "bottom") {
      return {
        edge,
        path: `M${x1} ${y1}C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`,
        label: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 },
      };
    }

    if (side.from === "right" && side.to === "right") {
      const bow = x1 + 40;

      return {
        edge,
        path: `M${x1} ${y1}C${bow} ${y1} ${bow} ${y2} ${x2} ${y2}`,
        label: { x: x1 + 30, y: (y1 + y2) / 2 },
      };
    }

    if (Math.abs(from.level - to.level) > 1 && side.from === "right") {
      // The lane below the block's row when the other end is lower or level, above it when higher.
      const lane = to.slot >= from.slot ? from.y + from.height + 16 : from.y - 41;
      const a = x1 + 46;
      const b = x2 - 46;

      return {
        edge,
        path: `M${x1} ${y1}C${x1 + 26} ${y1} ${x1 + 20} ${lane} ${a} ${lane}L${b} ${lane}C${x2 - 20} ${lane} ${x2 - 26} ${y2} ${x2} ${y2}`,
        label: { x: (a + b) / 2, y: lane },
        lane: { from: a, to: b },
      };
    }

    const middle = (x1 + x2) / 2;

    return {
      edge,
      path: `M${x1} ${y1}C${middle} ${y1} ${middle} ${y2} ${x2} ${y2}`,
      label: { x: middle, y: (y1 + y2) / 2 },
    };
  });
}

/** The height of the focused block's card, which also shows its three figures. */
export const focusCardHeight = 100;

/** How far a block is from the focused one: two hops up is -2, two hops down is 2. */
export type Hop = -2 | -1 | 0 | 1 | 2;

/** A block's own graph laid out: callers on the left, the block in the middle, what it calls on the right. */
export interface FocusLayout {
  /** The graph's width. */
  width: number;
  /** The graph's height. */
  height: number;
  /** Every block as a card; `level` is its column and `slot` its place in it. */
  nodes: PlacedNode[];
  /** How far each block is from the focused one, by its ID. */
  hops: Map<string, Hop>;
  /** The edges. */
  edges: PlacedEdge[];
  /** The column headings, with the words for the focused block's column. */
  heads: ColumnHead[];
  /** The band behind the callers that would break, or null when nothing calls it. */
  band: Box | null;
  /** The band's words, on one line or, in a narrow band, two. */
  bandLines: string[];
}

/**
 * How far each block of a focused answer is from the focused block, in hops of calls and reads: callers upstream
 * first, as they are the blast radius, then what it calls downstream. The hosts blocks run on sit one hop beyond them,
 * the focused block's own host under it.
 *
 * @param map - The focused answer.
 * @param id - The focused block's ID.
 * @returns Each block's hop.
 */
export function hopsFrom(map: Topology, id: string): Map<string, Hop> {
  const hops = new Map<string, Hop>([[id, 0]]);
  const follows = map.edges.filter((edge) => edge.kind !== "runs-on");
  const walk = (direction: 1 | -1) => {
    let wave = [id];

    for (const hop of [direction, direction * 2] as Hop[]) {
      wave = wave
        .flatMap((at) =>
          follows
            .filter((edge) => (direction < 0 ? edge.to === at : edge.from === at))
            .map((edge) => (direction < 0 ? edge.from : edge.to)),
        )
        .filter((other) => !hops.has(other));
      wave.forEach((other) => hops.set(other, hop));
    }
  };

  walk(-1);
  walk(1);

  for (const edge of map.edges.filter((one) => one.kind === "runs-on")) {
    const from = hops.get(edge.from);

    if (from !== undefined && !hops.has(edge.to)) {
      hops.set(edge.to, edge.from === id ? 0 : (Math.min(2, Math.max(from, 0) + 1) as Hop));
    }
  }

  for (const node of map.nodes) {
    if (!hops.has(node.id)) {
      hops.set(node.id, 2);
    }
  }

  return hops;
}

/**
 * Lays out a block's own graph from its focused answer (ADR 0043): five columns, two hops up, its callers, the block,
 * what it calls, and two hops down, each in the server's order; the block's host under it; and a band behind the
 * callers, which would break if it fails.
 *
 * @param map - The focused answer.
 * @param id - The focused block's ID.
 * @returns Where everything goes.
 */
export function layoutFocus(map: Topology, id: string): FocusLayout {
  const columnPitch = 216;
  const rowPitch = 94;
  const top = 64;
  const hops = hopsFrom(map, id);
  const used = ([-2, -1, 0, 1, 2] as Hop[]).filter((hop) => [...hops.values()].includes(hop));
  const nodes: PlacedNode[] = [];
  let bottom = top + focusCardHeight;
  const slots = new Map<string, number>();
  // A block sits as high as the highest block beside it toward the middle, so the edges between columns do not cross;
  // the server's order breaks ties. The columns are ordered from the middle outward.
  const inner = (node: TopologyNode, hop: Hop) => {
    const toward = hop > 0 ? hop - 1 : hop + 1;
    const beside = map.edges
      .filter((edge) => edge.from === node.id || edge.to === node.id)
      .map((edge) => (edge.from === node.id ? edge.to : edge.from))
      .filter((other) => hops.get(other) === toward)
      .map((other) => slots.get(other) ?? Infinity);

    return Math.min(Infinity, ...beside);
  };

  for (const hop of ([0, 1, 2, -1, -2] as Hop[]).filter((one) => used.includes(one))) {
    const level = used.indexOf(hop);
    const x = margin + level * columnPitch;
    const column = map.nodes
      .filter((node) => hops.get(node.id) === hop)
      .map((node) => ({ node, near: hop === 0 ? 0 : inner(node, hop) }))
      .sort((a, b) => (a.node.id === id ? -1 : b.node.id === id ? 1 : a.near - b.near || a.node.row - b.node.row))
      .map((one) => one.node);
    let y = top;

    column.forEach((node, slot) => {
      const height = node.id === id ? focusCardHeight : card.height;
      slots.set(node.id, slot);
      nodes.push({ node, level, slot, x, y, width: card.width, height });
      y += height + (node.id === id ? 44 : rowPitch - card.height);
      bottom = Math.max(bottom, y - (node.id === id ? 44 : rowPitch - card.height));
    });
  }

  const count = (hop: Hop) => [...hops.values()].filter((one) => one === hop).length;
  const focused = map.nodes.find((node) => node.id === id);
  const words: Record<Hop, string> = {
    [-2]: "2 hops up",
    [-1]: `Calls it · ${count(-1)}`,
    0: focused?.kind === "service" ? "This service" : "This block",
    1: `It calls · ${count(1)}`,
    2: "2 hops down",
  };
  const heads = used.map((hop, level) => ({
    key: String(hop),
    text: words[hop],
    count: count(hop),
    x: margin + level * columnPitch,
    y: 30,
  }));
  const callers = nodes.filter((placed) => (hops.get(placed.node.id) ?? 0) < 0);
  let band: Box | null = null;
  let bandLines: string[] = [];

  if (callers.length > 0) {
    const left = Math.min(...callers.map((one) => one.x)) - 12;
    const right = Math.max(...callers.map((one) => one.x + one.width)) + 12;
    const lowest = Math.max(...callers.map((one) => one.y + one.height));
    const words = `⚠ Would break if ${focused?.name ?? "it"} fails`;
    // A band of one column has room for the words on two lines only.
    bandLines =
      textWidth(words, 11.5) + 28 <= right - left ? [words] : ["⚠ Would break if", `${focused?.name ?? "it"} fails`];
    band = { x: left, y: top - 22, width: right - left, height: lowest + 24 + bandLines.length * 16 - (top - 22) };
    bottom = Math.max(bottom, band.y + band.height);
  }

  return {
    width: margin * 2 + Math.max(1, used.length) * columnPitch - (columnPitch - card.width),
    height: bottom + margin,
    nodes,
    hops,
    edges: routeEdges(nodes, map.edges),
    heads,
    band,
    bandLines,
  };
}
