import type {
  TopologyMapBlock,
  TopologyMapBlockKind,
  TopologyMapBlockState,
  TopologyMapDocument,
  TopologyZone,
  TopologyZoneKind,
} from "../api/types";
import { blockRect, nextId, zoneAndInner, zoneHeading, zoneInset, zoneMin, type Rect } from "./topologyMapModel";
import { fitZone, gridStep, moveItems, noneSelected, selectionBounds, topLevel, type Picked } from "./topologyMapTools";

/*
 * Group and Arrange (ADR 0080): zones made from what telemetry knows of each block, and the blocks laid out by their
 * calls, in rows, or only tidied. Every function makes a new map, which the page shows as a preview before Apply makes
 * it one step of Undo. Pinned blocks stay where they are.
 */

/** How Arrange lays the map out: by its calls from left to right, in rows, or only snapped and pulled apart. */
export type Arrangement = "flow" | "grid" | "tidy";

/** What Group makes zones from. */
export type Grouping = "system" | "tier" | "clusters" | "host" | "environment";

/** The room between columns of a layout, in map units. */
const columnGap = 64;

/** The room between rows of a layout, in map units. */
const rowGap = 32;

/** Something a layout places: a block, or a zone with all it holds. */
interface Item {
  /** A block or a zone. */
  kind: "block" | "zone";
  /** Its ID. */
  id: string;
}

/** The key of an item, as the layout's graph names it. */
const keyOf = (item: Item) => `${item.kind}:${item.id}`;

/**
 * The columns of a layered layout: each node a column right of every node that calls it, cycles broken where they
 * close, and each column ordered by where its callers stand, so lines cross as little as a quick pass can make them.
 *
 * @param nodes - The nodes, in the order to start from (their reading order).
 * @param edges - The calls, from and to.
 * @returns The columns, left to right, each top to bottom.
 */
export function flowColumns(nodes: readonly string[], edges: readonly (readonly [string, string])[]): string[][] {
  const known = new Set(nodes);
  const out = new Map<string, string[]>(nodes.map((node) => [node, []]));

  for (const [from, to] of edges) {
    if (known.has(from) && known.has(to) && from !== to) {
      out.get(from)?.push(to);
    }
  }

  // A depth-first walk in the starting order: an edge back to a node still on the walk closes a cycle and is dropped.
  const kept = new Map<string, string[]>(nodes.map((node) => [node, []]));
  const state = new Map<string, "on" | "done">();
  const walk = (node: string) => {
    state.set(node, "on");

    for (const next of out.get(node) ?? []) {
      if (state.get(next) === "on") {
        continue;
      }

      kept.get(node)?.push(next);

      if (!state.has(next)) {
        walk(next);
      }
    }

    state.set(node, "done");
  };

  for (const node of nodes) {
    if (!state.has(node)) {
      walk(node);
    }
  }

  // Each node a column right of its furthest caller, in an order where callers come first.
  const callers = new Map<string, string[]>(nodes.map((node) => [node, []]));

  for (const [from, list] of kept) {
    for (const to of new Set(list)) {
      callers.get(to)?.push(from);
    }
  }

  const layer = new Map<string, number>();
  const layerOf = (node: string): number => {
    const known = layer.get(node);

    if (known !== undefined) {
      return known;
    }

    const value = Math.max(-1, ...(callers.get(node) ?? []).map(layerOf)) + 1;
    layer.set(node, value);

    return value;
  };

  const columns: string[][] = [];

  for (const node of nodes) {
    const at = layerOf(node);
    (columns[at] ??= []).push(node);
  }

  // Order each column by the mean place of its callers in the columns before it, keeping ties as they were.
  const place = new Map<string, number>();
  columns.forEach((column) => column.forEach((node, index) => place.set(node, index)));

  for (let at = 1; at < columns.length; at += 1) {
    const column = columns[at] ?? [];
    const mean = (node: string) => {
      const from = (callers.get(node) ?? []).map((one) => place.get(one) ?? 0);

      return from.length === 0 ? (place.get(node) ?? 0) : from.reduce((sum, one) => sum + one, 0) / from.length;
    };
    const sorted = column
      .map((node, index) => ({ node, index, mean: mean(node) }))
      .sort((one, other) => one.mean - other.mean || one.index - other.index)
      .map((one) => one.node);
    columns[at] = sorted;
    sorted.forEach((node, index) => place.set(node, index));
  }

  return columns.filter((column) => column.length > 0);
}

/** The box of an item on a map. */
function rectOf(map: TopologyMapDocument, item: Item): Rect {
  if (item.kind === "block") {
    const block = map.blocks.find((one) => one.id === item.id);

    return block ? blockRect(block) : { x: 0, y: 0, width: 0, height: 0 };
  }

  const zone = map.zones.find((one) => one.id === item.id);

  return zone ? { x: zone.x, y: zone.y, width: zone.width, height: zone.height } : { x: 0, y: 0, width: 0, height: 0 };
}

/** Puts a block at a place, keeping the zone it is in, as a layout decides both. */
function placeBlock(map: TopologyMapDocument, id: string, x: number, y: number): TopologyMapDocument {
  return {
    ...map,
    blocks: map.blocks.map((one) =>
      one.id === id ? { ...one, x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)) } : one,
    ),
  };
}

/** Puts an item's top left corner at a place: a zone carries what it holds. */
function placeItem(map: TopologyMapDocument, item: Item, x: number, y: number): TopologyMapDocument {
  if (item.kind === "block") {
    return placeBlock(map, item.id, x, y);
  }

  const rect = rectOf(map, item);

  return moveItems(map, { ...noneSelected, zones: [item.id] }, x - rect.x, y - rect.y);
}

/** The item of a container a block belongs to: the block itself, or the zone in the container that holds it. */
function itemOfBlock(map: TopologyMapDocument, blockId: string, container: string | null): Item | null {
  const block = map.blocks.find((one) => one.id === blockId);

  if (!block) {
    return null;
  }

  if (block.zone === container) {
    return { kind: "block", id: block.id };
  }

  const parents = new Map(map.zones.map((one) => [one.id, one.parent]));
  let zone = block.zone;

  // Climb until the zone whose parent is the container; a block outside the container belongs to none of its items.
  for (let guard = 0; zone !== null && guard <= map.zones.length; guard += 1) {
    const parent = parents.get(zone) ?? null;

    if (parent === container) {
      return { kind: "zone", id: zone };
    }

    zone = parent;
  }

  return null;
}

/** The calls between items, from the map's lines whose ends fall in two different items. */
function edgesBetween(map: TopologyMapDocument, items: Item[], container: string | null): [string, string][] {
  const keys = new Set(items.map(keyOf));
  const edges: [string, string][] = [];

  for (const line of map.lines) {
    const from = itemOfBlock(map, line.from, container);
    const to = itemOfBlock(map, line.to, container);

    if (from && to && keys.has(keyOf(from)) && keys.has(keyOf(to)) && keyOf(from) !== keyOf(to)) {
      edges.push([keyOf(from), keyOf(to)]);
    }
  }

  return edges;
}

/** Items in reading order: top to bottom, then left to right. */
function readingOrder(map: TopologyMapDocument, items: Item[]): Item[] {
  return [...items].sort((one, other) => {
    const a = rectOf(map, one);
    const b = rectOf(map, other);

    return a.y - b.y || a.x - b.x;
  });
}

/** Lays out items in columns from a corner: each column as wide as its widest item, items stacked with a gap. */
function placeColumns(
  map: TopologyMapDocument,
  columns: Item[][],
  origin: { x: number; y: number },
): TopologyMapDocument {
  let next = map;
  let x = origin.x;

  for (const column of columns) {
    let y = origin.y;
    let widest = 0;

    for (const item of column) {
      const rect = rectOf(next, item);
      next = placeItem(next, item, x, y);
      y += rect.height + rowGap;
      widest = Math.max(widest, rect.width);
    }

    x += widest + columnGap;
  }

  return next;
}

/** Lays out items in rows of about as many as there are rows, each cell as big as the biggest in its row and column. */
function placeGrid(map: TopologyMapDocument, items: Item[], origin: { x: number; y: number }): TopologyMapDocument {
  const across = Math.max(1, Math.ceil(Math.sqrt(items.length)));
  const rects = items.map((item) => rectOf(map, item));
  const widths: number[] = [];
  const heights: number[] = [];

  rects.forEach((rect, index) => {
    const column = index % across;
    const row = Math.floor(index / across);
    widths[column] = Math.max(widths[column] ?? 0, rect.width);
    heights[row] = Math.max(heights[row] ?? 0, rect.height);
  });

  let next = map;

  items.forEach((item, index) => {
    const column = index % across;
    const row = Math.floor(index / across);
    const x = origin.x + widths.slice(0, column).reduce((sum, one) => sum + one + columnGap, 0);
    const y = origin.y + heights.slice(0, row).reduce((sum, one) => sum + one + rowGap, 0);
    next = placeItem(next, item, x, y);
  });

  return next;
}

/** Whether a zone, or a zone inside it, holds a pinned block. */
function holdsPinned(map: TopologyMapDocument, zone: string): boolean {
  const zones = zoneAndInner(map, zone);

  return map.blocks.some((one) => one.pinned && one.zone !== null && zones.has(one.zone));
}

/** Where a zone's content starts: inside its inset, below its heading. */
function contentOrigin(zone: TopologyZone): { x: number; y: number } {
  return { x: zone.x + zoneInset, y: zone.y + zoneHeading + zoneInset };
}

/** Lays out a container's items, its zones first laid out inside and fitted, by calls or in rows. */
function arrangeIn(
  map: TopologyMapDocument,
  container: string | null,
  how: "flow" | "grid",
  origin: { x: number; y: number },
): TopologyMapDocument {
  let next = map;
  const zones = next.zones.filter((one) => one.parent === container);

  for (const zone of zones) {
    next = arrangeIn(next, zone.id, how, contentOrigin(zone));
    next = fitZone(next, zone.id);
  }

  // A zone that holds a pinned block stays where it is, so the pinned block does too; its insides are still laid out.
  const items = readingOrder(next, [
    ...zones.filter((one) => !holdsPinned(next, one.id)).map((one): Item => ({ kind: "zone", id: one.id })),
    ...next.blocks
      .filter((one) => one.zone === container && !one.pinned)
      .map((one): Item => ({ kind: "block", id: one.id })),
  ]);

  if (items.length === 0) {
    return next;
  }

  if (how === "grid") {
    return placeGrid(next, items, origin);
  }

  const byKey = new Map(items.map((item) => [keyOf(item), item]));
  const columns = flowColumns(items.map(keyOf), edgesBetween(next, items, container)).map((column) =>
    column.flatMap((key) => byKey.get(key) ?? []),
  );

  return placeColumns(next, columns, origin);
}

/** Moves every block that covers a pinned one to the first free place below, as pinned blocks never move. */
function clearPinned(map: TopologyMapDocument): TopologyMapDocument {
  const pinned = map.blocks.filter((one) => one.pinned).map(blockRect);

  if (pinned.length === 0) {
    return map;
  }

  const covers = (rect: Rect, others: Rect[]) =>
    others.some(
      (one) =>
        rect.x < one.x + one.width &&
        one.x < rect.x + rect.width &&
        rect.y < one.y + one.height &&
        one.y < rect.y + rect.height,
    );
  let next = map;

  for (const block of map.blocks.filter((one) => !one.pinned)) {
    let rect = blockRect(next.blocks.find((one) => one.id === block.id) ?? block);
    const others = () => next.blocks.filter((one) => one.id !== block.id).map(blockRect);

    // One card and a gap at a time; there are finitely many blocks, so this ends.
    if (covers(rect, pinned)) {
      while (covers(rect, others())) {
        rect = { ...rect, y: rect.y + rect.height + rowGap };
      }

      next = placeBlock(next, block.id, rect.x, rect.y);
    }
  }

  return next;
}

/** Snaps every block not pinned to the grid and pulls apart cards on one another, then grows zones round their blocks. */
function tidy(map: TopologyMapDocument, only: Set<string> | null): TopologyMapDocument {
  const snap = (at: number) => Math.round(at / gridStep) * gridStep;
  let next: TopologyMapDocument = {
    ...map,
    blocks: map.blocks.map((one) =>
      one.pinned || (only && !only.has(one.id)) ? one : { ...one, x: snap(one.x), y: snap(one.y) },
    ),
  };
  const order = [...next.blocks].sort((one, other) => one.y - other.y || one.x - other.x);
  const placed: Rect[] = next.blocks.filter((one) => one.pinned || (only && !only.has(one.id))).map(blockRect);

  for (const block of order) {
    if (block.pinned || (only && !only.has(block.id))) {
      continue;
    }

    let rect = blockRect(block);
    const covered = () =>
      placed.find(
        (one) =>
          rect.x < one.x + one.width &&
          one.x < rect.x + rect.width &&
          rect.y < one.y + one.height &&
          one.y < rect.y + rect.height,
      );

    for (let other = covered(); other; other = covered()) {
      rect = { ...rect, y: snap(other.y + other.height + gridStep * 2) };
    }

    placed.push(rect);
    next = placeBlock(next, block.id, rect.x, rect.y);
  }

  // Deepest zones first, so a zone grown round its blocks then fits inside its parent as that grows.
  const depth = (zone: TopologyZone): number => {
    let count = 0;
    let parent = zone.parent;
    const parents = new Map(next.zones.map((one) => [one.id, one.parent]));

    while (parent && count <= next.zones.length) {
      count += 1;
      parent = parents.get(parent) ?? null;
    }

    return count;
  };

  for (const zone of [...next.zones].sort((one, other) => depth(other) - depth(one))) {
    const held = [
      ...next.blocks.filter((one) => one.zone === zone.id).map(blockRect),
      ...next.zones
        .filter((one) => one.parent === zone.id)
        .map((one) => ({ x: one.x, y: one.y, width: one.width, height: one.height })),
    ];

    if (held.length === 0) {
      continue;
    }

    const left = Math.min(zone.x, ...held.map((one) => one.x - zoneInset));
    const top = Math.min(zone.y, ...held.map((one) => one.y - zoneHeading - zoneInset));
    const right = Math.max(zone.x + zone.width, ...held.map((one) => one.x + one.width + zoneInset));
    const bottom = Math.max(zone.y + zone.height, ...held.map((one) => one.y + one.height + zoneInset));
    next = {
      ...next,
      zones: next.zones.map((one) =>
        one.id === zone.id
          ? {
              ...one,
              x: Math.max(0, left),
              y: Math.max(0, top),
              width: right - Math.max(0, left),
              height: bottom - Math.max(0, top),
            }
          : one,
      ),
    };
  }

  return next;
}

/**
 * Arranges the map, or only what is selected: Flow lays blocks and zones out by their calls from left to right,
 * zones first laid out inside and fitted round what they hold; Grid puts them in rows; Tidy only snaps them to the grid
 * and pulls apart cards on one another. Pinned blocks stay where they are, and nothing else is left on them.
 *
 * @param map - The map or its draft.
 * @param how - Flow, Grid, or Tidy.
 * @param picked - What to arrange, or null for the whole map.
 * @returns The arranged map, to preview.
 */
export function arrange(map: TopologyMapDocument, how: Arrangement, picked: Picked | null): TopologyMapDocument {
  if (how === "tidy") {
    return tidy(map, picked ? new Set(picked.blocks) : null);
  }

  if (picked === null) {
    return clearPinned(arrangeIn(map, null, how, { x: 0, y: 0 }));
  }

  // A selection is laid out where it stands, as a set of its own: its zones laid out inside, its blocks keeping their
  // zones, and what a selected zone holds moving only with it.
  const outer = topLevel(map, picked);
  const bounds = selectionBounds(map, outer);
  let next = map;

  for (const zone of outer.zones) {
    const found = next.zones.find((one) => one.id === zone);

    if (found) {
      next = fitZone(arrangeIn(next, zone, how, contentOrigin(found)), zone);
    }
  }

  const unpinned = new Set(next.blocks.filter((one) => !one.pinned).map((one) => one.id));
  const items = readingOrder(next, [
    ...outer.zones.filter((id) => !holdsPinned(next, id)).map((id): Item => ({ kind: "zone", id })),
    ...outer.blocks.filter((id) => unpinned.has(id)).map((id): Item => ({ kind: "block", id })),
  ]);

  if (how === "grid") {
    return placeGrid(next, items, bounds);
  }

  const keys = new Set(items.map(keyOf));
  const edges: [string, string][] = [];

  for (const line of next.lines) {
    const from = `block:${line.from}`;
    const to = `block:${line.to}`;

    if (keys.has(from) && keys.has(to)) {
      edges.push([from, to]);
    }
  }

  const byKey = new Map(items.map((item) => [keyOf(item), item]));
  const columns = flowColumns(items.map(keyOf), edges).map((column) => column.flatMap((key) => byKey.get(key) ?? []));

  return placeColumns(next, columns, bounds);
}

/** The tier a kind of block stands in, for Group by tier. */
export function tierOf(kind: TopologyMapBlockKind): string {
  switch (kind) {
    case "user":
    case "outside":
    case "vendor":
      return "Users and outside";
    case "network":
    case "host":
      return "Edge";
    case "service":
      return "Services";
    case "database":
      return "Data";
    default:
      return "Other";
  }
}

/** The environment in a link such as "service:production:orders-api", for blocks telemetry gives none. */
function environmentOfLink(link: string | null): string | null {
  const parts = link?.split(":") ?? [];

  return parts.length >= 3 && parts[0] !== "host" ? (parts[1] ?? null) || null : null;
}

/** The groups of blocks that call one another, named after the block with the most lines in each. */
function clustersOf(map: TopologyMapDocument, blocks: TopologyMapBlock[]): Map<string, string> {
  const ids = new Set(blocks.map((one) => one.id));
  const parent = new Map(blocks.map((one) => [one.id, one.id]));
  const root = (id: string): string => {
    const up = parent.get(id) ?? id;

    if (up === id) {
      return id;
    }

    const top = root(up);
    parent.set(id, top);

    return top;
  };
  const degree = new Map<string, number>();

  for (const line of map.lines) {
    if (ids.has(line.from) && ids.has(line.to)) {
      parent.set(root(line.from), root(line.to));
      degree.set(line.from, (degree.get(line.from) ?? 0) + 1);
      degree.set(line.to, (degree.get(line.to) ?? 0) + 1);
    }
  }

  const members = new Map<string, TopologyMapBlock[]>();

  for (const block of blocks) {
    const key = root(block.id);
    members.set(key, [...(members.get(key) ?? []), block]);
  }

  const names = new Map<string, string>();

  for (const group of members.values()) {
    // A block alone calls nothing among these: it joins no cluster.
    if (group.length < 2) {
      continue;
    }

    const hub = [...group].sort((one, other) => (degree.get(other.id) ?? 0) - (degree.get(one.id) ?? 0))[0];

    for (const block of group) {
      names.set(block.id, `${hub?.name} and its calls`);
    }
  }

  return names;
}

/** The kind of zone Group makes for a grouping. */
const zoneKindOf: Record<Grouping, TopologyZoneKind> = {
  system: "system",
  tier: "plain",
  clusters: "plain",
  host: "plain",
  environment: "environment",
};

/**
 * Groups blocks in zones by what telemetry knows of them (ADR 0080): the system they belong to, their tier from their
 * kind, the blocks that call one another, the host they run on, or their environment. For the whole map the zones it
 * had give way to the new ones, except those holding a pinned block; blocks with no group stay out of the zones. The
 * zones are then laid out by their calls, Flow inside each.
 *
 * @param map - The map or its draft.
 * @param states - How each block stands, with its system, host, and environment.
 * @param by - What to group by.
 * @param picked - The blocks to group, or null for the whole map.
 * @returns The grouped map, to preview.
 */
export function groupBlocks(
  map: TopologyMapDocument,
  states: ReadonlyMap<string, TopologyMapBlockState>,
  by: Grouping,
  picked: Picked | null,
): TopologyMapDocument {
  const chosen = new Set(picked?.blocks ?? map.blocks.map((one) => one.id));
  const blocks = map.blocks.filter((one) => chosen.has(one.id) && !one.pinned);
  const clusters = by === "clusters" ? clustersOf(map, blocks) : new Map<string, string>();
  const keyFor = (block: TopologyMapBlock): string | null => {
    const state = states.get(block.id);

    switch (by) {
      case "system":
        return state?.system ?? null;
      case "host":
        return state?.host ?? null;
      case "environment":
        return state?.environment ?? environmentOfLink(block.link);
      case "tier":
        return tierOf(block.kind);
      default:
        return clusters.get(block.id) ?? null;
    }
  };

  // The groups in the order their first block is read.
  const groups = new Map<string, string[]>();

  for (const block of [...blocks].sort((one, other) => one.y - other.y || one.x - other.x)) {
    const key = keyFor(block);

    if (key) {
      groups.set(key, [...(groups.get(key) ?? []), block.id]);
    }
  }

  if (groups.size === 0) {
    return map;
  }

  // For the whole map the old zones go, but a zone holding a pinned block stays with every zone around it.
  let zones = map.zones;

  if (picked === null) {
    const parents = new Map(map.zones.map((one) => [one.id, one.parent]));
    const keep = new Set<string>();

    for (const block of map.blocks.filter((one) => one.pinned && one.zone)) {
      for (let zone: string | null = block.zone; zone !== null && !keep.has(zone); zone = parents.get(zone) ?? null) {
        keep.add(zone);
      }
    }

    zones = map.zones.filter((one) => keep.has(one.id));
  }

  const kept = new Set(zones.map((one) => one.id));
  const taken = [
    ...map.zones.map((one) => one.id),
    ...map.blocks.map((one) => one.id),
    ...map.lines.map((one) => one.id),
  ];
  const made: TopologyZone[] = [];
  const zoneOf = new Map<string, string>();
  const bounds = picked ? selectionBounds(map, picked) : { x: 0, y: 0 };

  for (const [name, ids] of groups) {
    const id = nextId("z", taken);
    taken.push(id);
    made.push({
      id,
      name,
      kind: zoneKindOf[by],
      parent: null,
      x: bounds.x,
      y: bounds.y,
      width: zoneMin.width,
      height: zoneMin.height,
    });

    for (const block of ids) {
      zoneOf.set(block, id);
    }
  }

  let next: TopologyMapDocument = {
    ...map,
    zones: [...zones, ...made],
    blocks: map.blocks.map((one) => {
      const zone = zoneOf.get(one.id);

      if (zone) {
        return { ...one, zone };
      }

      // A block whose zone went joins none; for a selection, the rest keep theirs.
      return one.zone && !kept.has(one.zone) ? { ...one, zone: null } : one;
    }),
  };

  // Each new zone laid out inside by its calls and fitted round its blocks, then the zones in a row by their calls.
  for (const zone of made) {
    next = fitZone(arrangeIn(next, zone.id, "flow", contentOrigin(zone)), zone.id);
  }

  if (picked === null) {
    return clearPinned(arrangeIn(next, null, "flow", { x: 0, y: 0 }));
  }

  return arrange(next, "flow", { ...noneSelected, zones: made.map((one) => one.id) });
}
