import type { Topology, TopologyCriticality, TopologyEdge, TopologyGroup, TopologyNode } from "../api/types";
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
export const firstTop = 84;
/** The baseline of the column headings. */
const headY = 34;
/** A frame's heading above its first card, and its padding around the cards. */
const frameHead = 26;
const framePad = 8;
/** The room between one system's frame and the next band's heading. */
const bandGap = 40;
/** The room between one column of cards and the next, for an edge's label. */
const gapX = pitchX - card.width;
/** The straight run under an edge's arrowhead, so the arrow meets its block head on (VEY-169). */
const tip = 10;
/** The room between one card and the next in a column, for a frame's heading and a lane for long edges. */
const gapY = pitchY - card.height;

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
 * Where each column starts, left to right, so a column as wide as its widest card leaves the room for labels before
 * the next.
 *
 * @param widths - Each column's widest card.
 * @returns Each column's left edge.
 */
function columnLefts(widths: number[]): number[] {
  const lefts: number[] = [];
  let x = margin;

  for (const width of widths) {
    lefts.push(x);
    x += width + gapX;
  }

  return lefts;
}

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
  /** The ID of the host's own block, which the frame stands for, or null. */
  hostId: string | null;
  /** The ID of the system it frames, or null. */
  systemId: string | null;
  /** A system's or a host's criticality, shown as a chip beside its name, or null. */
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

/**
 * The group a frame draws (VEY-211): a system's ID, `host:<name>`, or `environment:<name>`, as the server names its
 * groups and its focus takes them; null for the blocks outside, or those of no environment, which are no group.
 *
 * @param frame - The frame.
 * @returns The group's ID, or null.
 */
export function groupIdOf(frame: PlacedFrame): string | null {
  if (frame.systemId) {
    return frame.systemId;
  }

  const key = frame.key.split("#")[0] ?? "";

  if (key.startsWith("host:")) {
    return key;
  }

  return key.startsWith("env:") && frame.sub === "environment" ? `environment:${key.slice("env:".length)}` : null;
}

/**
 * A group of the map by its ID (VEY-211): as the server answered it, or for an environment the map was drawn without,
 * as in edit mode, made from the blocks of that environment and their health.
 *
 * @param map - The map.
 * @param id - The group's ID.
 * @returns The group, or null when the map has none by that ID.
 */
export function groupOf(map: Topology, id: string): TopologyGroup | null {
  const found = map.groups.find((one) => one.id === id);

  if (found || !id.startsWith("environment:")) {
    return found ?? null;
  }

  const name = id.slice("environment:".length);
  const members = map.nodes.filter((node) => node.environment === name);

  return members.length === 0
    ? null
    : {
        id,
        kind: "environment",
        name,
        nodeIds: members.map((node) => node.id),
        ...groupHealth(members),
      };
}

/**
 * How a group's blocks are (VEY-211): how many burn, glow, and are calm, counted from the blocks themselves, so a
 * group drawn from an edit copy, which has no counts of its own, says the same as the server's.
 *
 * @param nodes - The group's blocks.
 * @returns The counts.
 */
export function groupHealth(nodes: TopologyNode[]): { criticals: number; warnings: number; calm: number } {
  return {
    criticals: nodes.filter((node) => node.state === "critical").length,
    warnings: nodes.filter((node) => node.state === "warning").length,
    calm: nodes.filter((node) => node.state === "ok").length,
  };
}

/** An edge drawn on the map. */
export interface PlacedEdge {
  /** The dependency. */
  edge: TopologyEdge;
  /** The SVG path from the block that depends to the block it depends on. */
  path: string;
  /** Where its label goes. */
  label: EdgeLabelPlace;
  /** For an edge that runs in the lane between two rows: where along the lane its label may sit. */
  lane?: { from: number; to: number };
  /** For any other edge: where else along its line its label may sit, nearest its middle first. */
  along?: EdgeLabelPlace[];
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
  // Where each column starts; a wider card makes its column wider (VEY-169).
  let lefts: number[];

  if (groupBy === "system") {
    // The blocks with a line on the map by system, where runs-on lines are not drawn.
    const ids = new Set(shown.map((node) => node.id));
    const lined = new Set(
      map.edges
        .filter((edge) => edge.kind !== "runs-on" && ids.has(edge.from) && ids.has(edge.to))
        .flatMap((edge) => [edge.from, edge.to]),
    );
    ({ bottom, lefts } = placeBySystem(map, shown, levelOf, levels, lined, nodes, frames));
  } else {
    // A frame's blocks stay together, where its first block falls in the server's order.
    const columns = byLevel.map((column) => {
      const keyOf = (node: TopologyNode) => frameOf(node, groupBy, hostOf)?.key ?? `node:${node.id}`;
      const firstRow = new Map<string, number>();

      for (const node of column) {
        firstRow.set(keyOf(node), Math.min(firstRow.get(keyOf(node)) ?? Infinity, node.row));
      }

      return [...column].sort(
        (a, b) =>
          (firstRow.get(keyOf(a)) ?? 0) - (firstRow.get(keyOf(b)) ?? 0) ||
          keyOf(a).localeCompare(keyOf(b)) ||
          a.row - b.row,
      );
    });
    // A column is as wide as its widest card, and a card as tall as its own (VEY-169).
    lefts = columnLefts(columns.map((column) => Math.max(card.width, ...column.map((node) => cardOf(node).width))));
    bottom = firstTop + card.height;

    columns.forEach((ordered, level) => {
      const x = lefts[level] ?? margin;
      const placed: PlacedNode[] = [];
      let y = firstTop;

      ordered.forEach((node, slot) => {
        const size = cardOf(node);
        placed.push({ node, level, slot, x, y, width: size.width, height: size.height });
        y += size.height + gapY;
      });

      nodes.push(...placed);
      bottom = Math.max(bottom, ...placed.map((one) => one.y + one.height));

      // One frame for each run of blocks with the same host or environment.
      let first = 0;

      while (first < ordered.length) {
        const frame = frameOf(ordered[first] as TopologyNode, groupBy, hostOf);
        let last = first;

        while (
          last + 1 < ordered.length &&
          frameOf(ordered[last + 1] as TopologyNode, groupBy, hostOf)?.key === frame?.key
        ) {
          last += 1;
        }

        if (frame) {
          const members = placed.slice(first, last + 1);
          const top = (members[0]?.y ?? firstTop) - frameHead - framePad;
          const lowest = Math.max(...members.map((one) => one.y + one.height)) + framePad;
          frames.push({
            ...frame,
            key: `${frame.key}#${level}`,
            hostId: framed.get(frame.label) ?? null,
            systemId: null,
            // A host says how much it matters as a system does, once an Admin sets it (VEY-211).
            criticality:
              frame.icon === "host"
                ? (map.groups.find((one) => one.id === `host:${frame.label}`)?.criticality ?? null)
                : null,
            members: members.map((one) => one.node.id),
            x: x - framePad,
            y: top,
            width: Math.max(...members.map((one) => one.width)) + framePad * 2,
            height: lowest - top,
          });
        }

        first = last + 1;
      }
    });
  }

  const heads: ColumnHead[] = [];
  const count = (column: TopologyNode["column"]) => shown.filter((node) => node.column === column).length;

  if (hasEntry) {
    heads.push({ key: "entry", text: "Entry", count: count("entry"), x: lefts[0] ?? margin, y: headY });
  }

  if (serviceLevels.length > 0) {
    heads.push({
      key: "services",
      text: "Services",
      count: count("services"),
      x: lefts[hasEntry ? 1 : 0] ?? margin,
      y: headY,
    });
  }

  if (hasData) {
    heads.push({
      key: "data",
      text: "Data & outside",
      count: count("data"),
      x: lefts[levels - 1] ?? margin,
      y: headY,
    });
  }

  pinBlocks(nodes, frames);
  // Frames are drawn in order, the later on top. A frame stretched over pinned blocks can hold smaller frames, which
  // must stay on top so their headings can be clicked (VEY-212): the largest go first. The sort is stable, so frames
  // of one size keep the layout's order.
  frames.sort((a, b) => b.width * b.height - a.width * a.height);

  // By host the frames say what runs where, and by system each host's card says how many blocks run on it.
  const edges = routeEdges(
    nodes,
    map.edges.filter((edge) => !(groupBy !== "environment" && edge.kind === "runs-on")),
  );
  spreadLabels(edges, nodes);
  const right = Math.max(
    0,
    ...nodes.map((one) => one.x + one.width),
    ...frames.map((one) => one.x + one.width),
    // A label bowing out to the right of the last column stays inside the map.
    ...edges.map((one) => one.label.x + labelWidth(one) / 2),
  );
  // The map ends below what is drawn, not below where the layout would have put blocks someone pinned elsewhere, so
  // Fit fits the blocks rather than the room they left (VEY-169).
  const lowest =
    nodes.length + frames.length === 0
      ? bottom
      : Math.max(...nodes.map((one) => one.y + one.height), ...frames.map((one) => one.y + one.height));

  return {
    width: Math.max(margin * 2 + card.width, right + margin),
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
 * Moves edge labels along their lines when they would cover a block or another edge's label: two edges centred
 * between the same two columns, one in a lane and one between neighbours, otherwise put their labels on each other,
 * and on a map someone arranged a line can pass right behind a card (VEY-169). Each label stays at its line's middle
 * when that is free; a lane label stays as near its lane's middle as it can, and steps just off the lane only when the
 * lane has no room left.
 *
 * @param edges - The routed edges; their labels are moved in place.
 * @param nodes - The blocks, whose cards the labels keep clear of.
 */
export function spreadLabels(edges: PlacedEdge[], nodes: PlacedNode[] = []): void {
  const cards: Box[] = nodes.map((one) => ({ x: one.x, y: one.y, width: one.width, height: one.height }));
  const taken: Box[] = [...cards];
  const boxAt = (placed: PlacedEdge, x: number, y = placed.label.y): Box => {
    const width = labelWidth(placed);

    return { x: x - width / 2 - 4, y: y - 13, width: width + 8, height: 26 };
  };
  const overlaps = (a: Box, b: Box) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

  for (const placed of edges.filter((one) => !one.lane && labelWidth(one) > 0)) {
    const line = [placed.label, ...(placed.along ?? [])];
    // On its line where that is free; where the line runs between cards with no room, just beside it.
    const spot =
      [
        ...line,
        ...[
          [0, 24],
          [0, -24],
          [40, 0],
          [-40, 0],
          [0, 48],
          [0, -48],
        ].flatMap(([dx = 0, dy = 0]) => line.map((one) => ({ x: one.x + dx, y: one.y + dy }))),
      ].find((one) => !taken.some((box) => overlaps(box, boxAt(placed, one.x, one.y)))) ?? placed.label;
    placed.label = spot;
    taken.push(boxAt(placed, spot.x, spot.y));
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
    // On the lane where there is room; where its labels do not fit side by side, just above or below it, so none is
    // hidden under another (VEY-169).
    const spot = [0, 24, -24, 48, -48]
      .flatMap((dy) => places.map((x) => ({ x, y: placed.label.y + dy })))
      .find((one) => !taken.some((box) => overlaps(box, boxAt(placed, one.x, one.y)))) ?? {
      x: middle,
      y: placed.label.y,
    };
    placed.label = spot;
    taken.push(boxAt(placed, spot.x, spot.y));
  }
}

/**
 * Lays the blocks out in bands, one for each system in the map's order and then one for the blocks in no system, left
 * loose without a frame. Each band keeps the columns, so a system reads as a row of the map with a frame across it, as
 * the approved edit mode draws it. A system with no block yet keeps a frame of one row, so it can still be selected.
 * Blocks with a line on the map keep their columns; those without one fill the free cells of their band. A column is
 * as wide as its widest card in any band, and a row as tall as its tallest (VEY-169).
 *
 * @returns The bottom of the last band's cards, and where each column starts.
 */
function placeBySystem(
  map: Topology,
  shown: TopologyNode[],
  levelOf: (node: TopologyNode) => number,
  levels: number,
  lined: Set<string>,
  nodes: PlacedNode[],
  frames: PlacedFrame[],
): { bottom: number; lefts: number[] } {
  const systems = map.groups.filter((group) => group.kind === "system");
  const ids = new Set(systems.map((group) => group.id));
  const bands = [
    ...systems.map((system) => ({ system, members: shown.filter((node) => node.system === system.id) })),
    { system: null, members: shown.filter((node) => node.system === null || !ids.has(node.system)) },
  ].filter((band) => band.system !== null || band.members.length > 0);
  const columns = Math.max(1, levels);

  // First each band's cells, a column and a row for each block.
  const placed = bands.map((band) => {
    const byLevel = Array.from({ length: columns }, () => [] as TopologyNode[]);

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
        for (let level = 0; level < columns; level += 1) {
          if (!taken.has(`${level}:${row}`) && (best === null || Math.abs(level - own) < Math.abs(best.level - own))) {
            best = { level, row };
          }
        }
      }

      taken.add(`${best.level}:${best.row}`);
      cells.push({ node, ...best });
    }

    return { band, cells, rows: Math.max(1, ...cells.map((cell) => cell.row + 1)) };
  });

  // Then the columns, as wide as their widest card in any band.
  const widths = Array.from({ length: columns }, (_, level) =>
    Math.max(
      card.width,
      ...placed.flatMap(({ cells }) =>
        cells.filter((cell) => cell.level === level).map((cell) => cardOf(cell.node).width),
      ),
    ),
  );
  const lefts = columnLefts(widths);
  const width = (lefts[columns - 1] ?? margin) + (widths[columns - 1] ?? card.width) - margin + framePad * 2;
  let top = firstTop;
  let firstSlot = 0;
  let bottom = firstTop;

  for (const { band, cells, rows } of placed) {
    // Each row as tall as its tallest card.
    const heights = Array.from({ length: rows }, (_, row) =>
      Math.max(card.height, ...cells.filter((cell) => cell.row === row).map((cell) => cardOf(cell.node).height)),
    );
    const tops: number[] = [];
    let y = top;

    for (const height of heights) {
      tops.push(y);
      y += height + gapY;
    }

    for (const { node, level, row } of cells) {
      const size = cardOf(node);
      nodes.push({
        node,
        level,
        slot: firstSlot + row,
        x: lefts[level] ?? margin,
        y: tops[row] ?? top,
        width: size.width,
        height: size.height,
      });
    }

    bottom = y - gapY;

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

  return { bottom, lefts };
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
    // A system keeps its band across the map while some of its blocks are where the layout put them; once all of them
    // are pinned, as after Arrange, it follows them, as a host's or environment's frame does (VEY-169).
    const kept =
      frame.systemId !== null && !frame.members.every((id) => pinned.has(id))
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
    // Every edge bends before the block and runs straight under its arrowhead, so the arrow meets the block head on
    // rather than on a kink (VEY-169). This is where the bend ends.
    const ex = side.to === "left" ? x2 - tip : side.to === "right" ? x2 + tip : x2;
    const ey = side.to === "top" ? y2 - tip : side.to === "bottom" ? y2 + tip : y2;
    const end = `${ex} ${ey}L${x2} ${y2}`;

    if (side.from === "top" || side.from === "bottom") {
      const middle = (y1 + ey) / 2;

      return {
        edge,
        path: `M${x1} ${y1}C${x1} ${middle} ${x2} ${middle} ${end}`,
        label: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 },
        along: alongCurve([x1, y1], [x1, middle], [x2, middle], [ex, ey]),
      };
    }

    if (side.from === "right" && side.to === "right") {
      const bow = Math.max(x1, ex) + 40;

      return {
        edge,
        path: `M${x1} ${y1}C${bow} ${y1} ${bow} ${y2} ${end}`,
        label: { x: x1 + 30, y: (y1 + y2) / 2 },
        along: alongCurve([x1, y1], [bow, y1], [bow, y2], [ex, ey]),
      };
    }

    if (Math.abs(from.level - to.level) > 1 && side.from === "right") {
      // The lane below the block's row when the other end is lower or level, above it when higher. The bend into the
      // other block is as long as the drop asks, up to the room between columns, so a long drop ends in a gentle S
      // rather than a hook under the arrow.
      const lane = to.slot >= from.slot ? from.y + from.height + 16 : from.y - 41;
      // Leaving, the old short bend keeps the lane long enough for the labels of the edges that share it.
      const out = 46;
      const into = bendLength(ey - lane);
      const a = x1 + out;
      const b = ex - into;

      return {
        edge,
        path: `M${x1} ${y1}C${x1 + out / 2} ${y1} ${x1 + out / 2} ${lane} ${a} ${lane}L${b} ${lane}C${b + into / 2} ${lane} ${b + into / 2} ${ey} ${end}`,
        label: { x: (a + b) / 2, y: lane },
        // A label may sit anywhere the line runs near the lane: its straight part and the first half of each bend.
        lane: { from: x1 + out / 2, to: b + into / 2 },
      };
    }

    const middle = (x1 + ex) / 2;

    return {
      edge,
      path: `M${x1} ${y1}C${middle} ${y1} ${middle} ${ey} ${end}`,
      label: { x: middle, y: (y1 + y2) / 2 },
      along: alongCurve([x1, y1], [middle, y1], [middle, ey], [ex, ey]),
    };
  });
}

/**
 * Places on a curve where an edge's label may sit instead of its middle, nearest the middle first and never in the
 * curve's first or last fifth, where the label would sit on a block.
 *
 * @returns The places, in map units.
 */
function alongCurve(
  start: [number, number],
  first: [number, number],
  second: [number, number],
  end: [number, number],
): EdgeLabelPlace[] {
  const at = (t: number, axis: 0 | 1) =>
    (1 - t) ** 3 * start[axis] +
    3 * (1 - t) ** 2 * t * first[axis] +
    3 * (1 - t) * t ** 2 * second[axis] +
    t ** 3 * end[axis];

  return [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8].map((t) => ({ x: at(t, 0), y: at(t, 1) }));
}

/**
 * How far along an edge bends to drop or climb from one height to another: longer for a longer drop, from the old
 * stub of 46 units up to the room between two columns.
 *
 * @param drop - How far it drops, or climbs.
 * @returns The bend's length across.
 */
function bendLength(drop: number): number {
  return Math.min(gapX - 12, Math.max(46, Math.abs(drop) * 0.8));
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
 * @param id - The focused block's ID, or the IDs of the blocks a focused host stands for (VEY-125).
 * @returns Each block's hop.
 */
export function hopsFrom(map: Topology, id: string | readonly string[]): Map<string, Hop> {
  const middle = typeof id === "string" ? [id] : [...id];
  const hops = new Map<string, Hop>(middle.map((one) => [one, 0]));
  const follows = map.edges.filter((edge) => edge.kind !== "runs-on");
  const walk = (direction: 1 | -1) => {
    let wave = middle;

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
      hops.set(edge.to, middle.includes(edge.from) ? 0 : (Math.min(2, Math.max(from, 0) + 1) as Hop));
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
 * callers, which would break if it fails. A focused host (VEY-125) puts the blocks that run on it in the middle, each
 * in an ordinary card, and the band and headings speak of them.
 *
 * @param map - The focused answer.
 * @param id - The focused block's ID, or the host's (`host:<name>`).
 * @param name - What to call it in the band; the focused block's own name when left out.
 * @returns Where everything goes.
 */
export function layoutFocus(map: Topology, id: string, name?: string): FocusLayout {
  const columnPitch = 216;
  const rowPitch = 94;
  const top = 64;
  const members = map.focus?.node === id ? map.focus.members : [id];
  const many = members.length !== 1 || members[0] !== id;
  const hops = hopsFrom(map, members);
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
  const called = name ?? focused?.name ?? "it";
  const words: Record<Hop, string> = {
    [-2]: "2 hops up",
    [-1]: `${many ? "Calls them" : "Calls it"} · ${count(-1)}`,
    0: many ? `Runs here · ${members.length}` : focused?.kind === "service" ? "This service" : "This block",
    1: `${many ? "They call" : "It calls"} · ${count(1)}`,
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
    const words = `⚠ Would break if ${called} fails`;
    // A band of one column has room for the words on two lines only.
    bandLines = textWidth(words, 11.5) + 28 <= right - left ? [words] : ["⚠ Would break if", `${called} fails`];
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
