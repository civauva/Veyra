import type { Topology, TopologyCriticality, TopologyEdge, TopologyGroup, TopologyNode } from "../api/types";
import {
  arrange,
  card,
  framedHosts,
  margin,
  type ArrangedGroup,
  type ArrangedKind,
  type Arrangement,
  type Box,
  type GroupBy,
} from "./arrangement";
import { edgeLabel, textWidth } from "./topologyFormat";

export { arrange, card, cardOf, framedHosts, margin, serviceDepths } from "./arrangement";
export type { Box, GroupBy } from "./arrangement";

/** From one column of cards to the next, for an edge's sides and lanes: a card and the room for an edge's label. */
const pitchX = 220;
/** From one card to the next in a column, for an edge's sides and lanes. */
const pitchY = 118;
/** The top of the first card in the focus layout, under its headings. */
export const firstTop = 84;
/** The room between one column of cards and the next, for an edge's label. */
const gapX = pitchX - card.width;
/** The straight run under an edge's arrowhead, so the arrow meets its block head on (VEY-169). */
const tip = 10;

/** A block placed on the map. */
export interface PlacedNode extends Box {
  /** The block. */
  node: TopologyNode;
  /** Its column of cards, left to right, from 0, from where it stands. */
  level: number;
  /** Its row, top to bottom, from 0, from where it stands. */
  slot: number;
}

/** A frame around the blocks of one group of the arrangement (VEY-224): a system, a host, an environment, or none. */
export interface PlacedFrame extends Box {
  /** Unique on the map. */
  key: string;
  /** The group's ID in the arrangement: a system's ID, `host:<name>`, `environment:<name>`, `none`, or `outside`. */
  group: string;
  /** What the group is. */
  kind: ArrangedKind;
  /** The host's, environment's, or system's name, "No system", or "outside". */
  label: string;
  /** The words after it: "host", "environment", or a count of blocks. */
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
  /** Whether someone placed it, rather than the arrangement. */
  placed: boolean;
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
 * groups and its focus takes them; null for the blocks outside, or those in no group, which are no group of the model.
 *
 * @param frame - The frame.
 * @returns The group's ID, or null.
 */
export function groupIdOf(frame: PlacedFrame): string | null {
  return frame.kind === "none" || frame.kind === "outside" ? null : frame.group;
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
  /** The column headings; none since groups stand where they are placed (VEY-224), kept for the focus layout. */
  heads: ColumnHead[];
  /** The arrangement it draws, shared with the city. */
  arrangement: Arrangement;
}

/** A frame's picture, words, and links for a group of the arrangement. */
function frameOf(map: Topology, group: ArrangedGroup, hostFrames: Map<string, string>): PlacedFrame {
  const count = `${group.members.length} ${group.members.length === 1 ? "block" : "blocks"}`;
  const modelGroup = map.groups.find((one) => one.id === group.id);
  const common = {
    key: `group:${group.id}`,
    group: group.id,
    kind: group.kind,
    label: group.name,
    members: group.members,
    placed: group.placed,
    hostId: null,
    systemId: null,
    criticality: modelGroup?.criticality ?? null,
    x: group.x,
    y: group.y,
    width: group.width,
    height: group.height,
  };

  switch (group.kind) {
    case "system":
      return { ...common, sub: count, icon: "group", systemId: group.id };
    case "host":
      return { ...common, sub: "host", icon: "host", hostId: hostFrames.get(group.name) ?? null };
    case "environment":
      return { ...common, sub: "environment", icon: "layers" };
    case "outside":
      return { ...common, label: "outside", sub: count, icon: "globe" };
    default:
      return { ...common, sub: count, icon: "group" };
  }
}

/**
 * Lays out the map from the one arrangement it shares with the city (VEY-224): a frame for every group where its box
 * stands, and each block's card where its place is. Runs-on edges are drawn by environment only: by host the frames
 * say it, by system the host's card does.
 *
 * @param map - The map the server answered, with the catalog's places.
 * @param groupBy - How to group the blocks.
 * @returns Where everything goes.
 */
export function layoutMap(map: Topology, groupBy: GroupBy): MapLayout {
  const arrangement = arrange(map, groupBy, { hostsAsFrames: true });
  const hostFrames = groupBy === "host" ? framedHosts(map) : new Map<string, string>();
  const nodes: PlacedNode[] = map.nodes.flatMap((node) => {
    const placed = arrangement.blocks.get(node.id);

    // A block's column and row come from where it stands, so its edges leave and enter by the sides that face their
    // other ends.
    return placed
      ? [
          {
            node,
            x: placed.x,
            y: placed.y,
            width: placed.width,
            height: placed.height,
            level: Math.max(0, Math.round((placed.x - margin) / pitchX)),
            slot: Math.max(0, Math.round((placed.y - firstTop) / pitchY)),
          },
        ]
      : [];
  });
  // Frames are drawn in order, the later on top: the largest first, so a smaller one over it keeps its heading.
  const frames = arrangement.groups
    .map((group) => frameOf(map, group, hostFrames))
    .sort((a, b) => b.width * b.height - a.width * a.height);
  // By host the frames say what runs where, and by system each host's card says how many blocks run on it.
  const edges = routeEdges(
    nodes,
    map.edges.filter((edge) => !(groupBy !== "environment" && edge.kind === "runs-on")),
  );
  spreadLabels(edges, nodes);
  const right = Math.max(
    arrangement.width - margin,
    // A label bowing out to the right of the last column stays inside the map.
    ...edges.map((one) => one.label.x + labelWidth(one) / 2),
  );

  return {
    width: Math.max(margin * 2 + card.width, right + margin),
    height: arrangement.height,
    nodes,
    frames,
    edges,
    heads: [],
    arrangement,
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
    // Lines run across and down with rounded corners (ADR 0074), and end straight under the arrowhead.
    const drawnAs = (points: Point[]) => `${elbows(points)}L${x2} ${y2}`;
    const into = side.to === "top" || side.to === "bottom";

    if (side.from === "top" || side.from === "bottom") {
      const middle = (y1 + ey) / 2;
      const points: Point[] = into
        ? [
            [x1, y1],
            [x1, middle],
            [ex, middle],
            [ex, ey],
          ]
        : [
            [x1, y1],
            [x1, ey],
            [ex, ey],
          ];

      return {
        edge,
        path: drawnAs(points),
        label: { x: (x1 + x2) / 2, y: into ? middle : (y1 + y2) / 2 },
        along: alongLine(points),
      };
    }

    if (side.from === "right" && side.to === "right") {
      const bow = Math.max(x1, ex) + 40;
      const points: Point[] = [
        [x1, y1],
        [bow, y1],
        [bow, ey],
        [ex, ey],
      ];

      return {
        edge,
        path: drawnAs(points),
        label: { x: bow, y: (y1 + y2) / 2 },
        along: alongLine(points),
      };
    }

    if (Math.abs(from.level - to.level) > 1 && side.from === "right") {
      // The lane below the block's row when the other end is lower or level, above it when higher. The bend into the
      // other block is as long as the drop asks, up to the room between columns, so a long drop ends in a gentle S
      // rather than a hook under the arrow.
      const lane = to.slot >= from.slot ? from.y + from.height + 16 : from.y - 41;
      // Leaving, the old short bend keeps the lane long enough for the labels of the edges that share it.
      const out = 46;
      const bend = bendLength(ey - lane);
      const a = x1 + out;
      const b = ex - bend;

      return {
        edge,
        path: drawnAs([
          [x1, y1],
          [x1 + out / 2, y1],
          [x1 + out / 2, lane],
          [b + bend / 2, lane],
          [b + bend / 2, ey],
          [ex, ey],
        ]),
        label: { x: (a + b) / 2, y: lane },
        // A label may sit anywhere the line runs near the lane: its straight part and the first half of each bend.
        lane: { from: x1 + out / 2, to: b + bend / 2 },
      };
    }

    const middle = (x1 + ex) / 2;
    const points: Point[] = into
      ? [
          [x1, y1],
          [ex, y1],
          [ex, ey],
        ]
      : [
          [x1, y1],
          [middle, y1],
          [middle, ey],
          [ex, ey],
        ];

    return {
      edge,
      path: drawnAs(points),
      label: { x: into ? (x1 + ex) / 2 : middle, y: into ? y1 : (y1 + y2) / 2 },
      along: alongLine(points),
    };
  });
}

/** A point on the map, in map units. */
type Point = [number, number];

/** How round a line's corners are, in map units, at most. */
const cornerRadius = 10;

/**
 * A line through points, each run straight across or down, its corners rounded (ADR 0074): a corner is as round as
 * {@link cornerRadius}, or less where a run is too short for it.
 *
 * @param points - The points, the first where the line starts; repeated points are left out.
 * @returns The path, without the arrowhead's stub.
 */
function elbows(points: Point[]): string {
  const at = points.filter(
    (point, index) => index === 0 || point[0] !== points[index - 1]?.[0] || point[1] !== points[index - 1]?.[1],
  );
  const [first] = at as [Point];
  let path = `M${first[0]} ${first[1]}`;

  for (let index = 1; index < at.length - 1; index += 1) {
    const [px, py] = at[index - 1] as Point;
    const [cx, cy] = at[index] as Point;
    const [nx, ny] = at[index + 1] as Point;
    const before = Math.hypot(cx - px, cy - py);
    const after = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(cornerRadius, before / 2, after / 2);
    const inX = cx - ((cx - px) / before) * r;
    const inY = cy - ((cy - py) / before) * r;
    const outX = cx + ((nx - cx) / after) * r;
    const outY = cy + ((ny - cy) / after) * r;

    path += `L${inX} ${inY}Q${cx} ${cy} ${outX} ${outY}`;
  }

  const last = at[at.length - 1] as Point;

  return at.length > 1 ? `${path}L${last[0]} ${last[1]}` : path;
}

/**
 * Places along a line where an edge's label may sit instead of its middle, nearest the middle first and never in the
 * line's first or last fifth, where the label would sit on a block.
 *
 * @param points - The line's points.
 * @returns The places, in map units.
 */
function alongLine(points: Point[]): EdgeLabelPlace[] {
  const runs = points.slice(1).map((point, index) => {
    const from = points[index] as Point;

    return { from, to: point, length: Math.hypot(point[0] - from[0], point[1] - from[1]) };
  });
  const total = runs.reduce((sum, run) => sum + run.length, 0);

  return [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8].map((t) => {
    let left = t * total;

    for (const run of runs) {
      if (left <= run.length && run.length > 0) {
        const share = left / run.length;

        return {
          x: run.from[0] + (run.to[0] - run.from[0]) * share,
          y: run.from[1] + (run.to[1] - run.from[1]) * share,
        };
      }

      left -= run.length;
    }

    const [x, y] = points[points.length - 1] as Point;

    return { x, y };
  });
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
