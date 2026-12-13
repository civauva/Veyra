import type { TopologyMapBlock, TopologyMapDocument, TopologyMapLine, TopologyZone } from "../api/types";
import {
  blockHeight,
  blockRect,
  blockWidth,
  heightOf,
  nextId,
  widthOf,
  zoneAndInner,
  zoneAt,
  zoneHeading,
  zoneInset,
  zoneMin,
  type Rect,
} from "./topologyMapModel";

/*
 * The editing tools of a topology map (ADR 0080): what is done to a selection of blocks and zones. Like the model,
 * every tool is a pure function that makes a new document, so each is one step of the draft's Undo.
 */

/** What is selected on the map in edit mode: blocks, zones, and lines, by their IDs. */
export interface Picked {
  /** The blocks. */
  blocks: string[];
  /** The zones; a zone carries what it holds. */
  zones: string[];
  /** The lines. */
  lines: string[];
}

/** Nothing selected. */
export const noneSelected: Picked = { blocks: [], zones: [], lines: [] };

/** How many items a selection holds. */
export function sizeOf(picked: Picked): number {
  return picked.blocks.length + picked.zones.length + picked.lines.length;
}

/** The smallest and largest a block may be drawn (TopologyMapRules on the server). */
export const blockLimits = { minWidth: 120, minHeight: 60, maxWidth: 600, maxHeight: 400 };

/** The grid places snap to, in map units. */
export const gridStep = 8;

/** How near, in map units, an edge or centre must come to another's to snap to it. */
export const snapReach = 6;

/** Where a moved selection lines up with another block: a line to draw while dragging. */
export interface Guide {
  /** "x" for a vertical line at an x, "y" for a horizontal line at a y. */
  axis: "x" | "y";
  /** Where it is, in map units. */
  at: number;
  /** Where it starts on the other axis. */
  from: number;
  /** Where it ends on the other axis. */
  to: number;
}

/** A zone's box. */
function zoneRect(zone: TopologyZone): Rect {
  return { x: zone.x, y: zone.y, width: zone.width, height: zone.height };
}

/** The box around boxes, or an empty box at 0,0 for none. */
function around(rects: Rect[]): Rect {
  if (rects.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const left = Math.min(...rects.map((one) => one.x));
  const top = Math.min(...rects.map((one) => one.y));
  const right = Math.max(...rects.map((one) => one.x + one.width));
  const bottom = Math.max(...rects.map((one) => one.y + one.height));

  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Whether two boxes share any area. */
function touches(one: Rect, other: Rect): boolean {
  return (
    one.x < other.x + other.width &&
    other.x < one.x + one.width &&
    one.y < other.y + other.height &&
    other.y < one.y + one.height
  );
}

/** Whether a box holds another whole. */
function holds(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/**
 * The zones a selection moves, with every zone inside them, and the blocks it moves: those picked, and those inside a
 * zone that moves, each once.
 */
function moving(map: TopologyMapDocument, picked: Picked): { zones: Set<string>; blocks: Set<string> } {
  const zones = new Set<string>();

  for (const id of picked.zones) {
    for (const inner of zoneAndInner(map, id)) {
      zones.add(inner);
    }
  }

  const blocks = new Set(picked.blocks);

  for (const block of map.blocks) {
    if (block.zone && zones.has(block.zone)) {
      blocks.add(block.id);
    }
  }

  return { zones, blocks };
}

/**
 * The box around what is selected: its blocks and zones.
 *
 * @param map - The map.
 * @param picked - The selection.
 * @returns The box, in map units.
 */
export function selectionBounds(map: TopologyMapDocument, picked: Picked): Rect {
  const blocks = map.blocks.filter((one) => picked.blocks.includes(one.id)).map(blockRect);
  const zones = map.zones.filter((one) => picked.zones.includes(one.id)).map(zoneRect);

  return around([...blocks, ...zones]);
}

/**
 * Moves what is selected together: blocks, and zones with what they hold, never past the map's top or left edge, so
 * the whole selection stops there keeping its shape. A block moved on its own lands in the zone its centre is in.
 *
 * @param map - The map.
 * @param picked - The selection.
 * @param dx - How far right, in map units.
 * @param dy - How far down, in map units.
 * @returns The map with them moved.
 */
export function moveItems(map: TopologyMapDocument, picked: Picked, dx: number, dy: number): TopologyMapDocument {
  const { zones, blocks } = moving(map, picked);

  if (zones.size === 0 && blocks.size === 0) {
    return map;
  }

  const rects = [
    ...map.zones.filter((one) => zones.has(one.id)).map(zoneRect),
    ...map.blocks.filter((one) => blocks.has(one.id)).map(blockRect),
  ];
  const box = around(rects);
  const by = { x: Math.round(Math.max(dx, -box.x)), y: Math.round(Math.max(dy, -box.y)) };

  if (by.x === 0 && by.y === 0) {
    return map;
  }

  const movedZones = map.zones.map((zone) =>
    zones.has(zone.id) ? { ...zone, x: zone.x + by.x, y: zone.y + by.y } : zone,
  );
  const next = { ...map, zones: movedZones };

  return {
    ...next,
    blocks: map.blocks.map((block) => {
      if (!blocks.has(block.id)) {
        return block;
      }

      const x = block.x + by.x;
      const y = block.y + by.y;

      // A block carried by its zone stays in it; one moved on its own goes where its centre lands.
      if (block.zone && zones.has(block.zone)) {
        return { ...block, x, y };
      }

      return { ...block, x, y, zone: zoneAt(next, { x: x + widthOf(block) / 2, y: y + heightOf(block) / 2 }) };
    }),
  };
}

/**
 * Gives a block a place and a size, within the limits the server keeps; the standard card keeps no size of its own.
 *
 * @param map - The map.
 * @param id - The block.
 * @param rect - Its new box, in map units.
 * @returns The map with the block resized.
 */
export function resizeBlock(map: TopologyMapDocument, id: string, rect: Rect): TopologyMapDocument {
  return {
    ...map,
    blocks: map.blocks.map((block) => {
      if (block.id !== id) {
        return block;
      }

      const width = Math.round(Math.min(blockLimits.maxWidth, Math.max(blockLimits.minWidth, rect.width)));
      const height = Math.round(Math.min(blockLimits.maxHeight, Math.max(blockLimits.minHeight, rect.height)));
      const standard = width === blockWidth && height === blockHeight;
      const x = Math.max(0, Math.round(rect.x));
      const y = Math.max(0, Math.round(rect.y));

      // A block grown or shrunk into another zone joins the zone its middle is in, as a moved one does.
      return {
        ...block,
        x,
        y,
        width: standard ? null : width,
        height: standard ? null : height,
        zone: zoneAt(map, { x: x + width / 2, y: y + height / 2 }),
      };
    }),
  };
}

/**
 * Gives a zone a place and a size, from any of its eight handles; never smaller than a name and a block need.
 *
 * @param map - The map.
 * @param id - The zone.
 * @param rect - Its new box, in map units.
 * @returns The map with the zone resized.
 */
export function setZoneRect(map: TopologyMapDocument, id: string, rect: Rect): TopologyMapDocument {
  return {
    ...map,
    zones: map.zones.map((zone) =>
      zone.id === id
        ? {
            ...zone,
            x: Math.max(0, Math.round(rect.x)),
            y: Math.max(0, Math.round(rect.y)),
            width: Math.round(Math.max(zoneMin.width, rect.width)),
            height: Math.round(Math.max(zoneMin.height, rect.height)),
          }
        : zone,
    ),
  };
}

/**
 * Fits a zone around what it holds, its blocks and its zones, with its inset and its heading's room. A zone that holds
 * nothing keeps its box.
 *
 * @param map - The map.
 * @param id - The zone.
 * @returns The map with the zone fitted.
 */
export function fitZone(map: TopologyMapDocument, id: string): TopologyMapDocument {
  const rects = [
    ...map.blocks.filter((block) => block.zone === id).map(blockRect),
    ...map.zones.filter((zone) => zone.parent === id).map(zoneRect),
  ];

  if (rects.length === 0) {
    return map;
  }

  const box = around(rects);
  const x = Math.max(0, box.x - zoneInset);
  const y = Math.max(0, box.y - zoneHeading - zoneInset);

  return setZoneRect(map, id, {
    x,
    y,
    width: box.x + box.width + zoneInset - x,
    height: box.y + box.height + zoneInset - y,
  });
}

/** The ways a selection lines up. */
export type Alignment = "left" | "center" | "right" | "top" | "middle" | "bottom";

/** The items of a selection as boxes, each with the selection that moves it alone. */
function itemsOf(map: TopologyMapDocument, all: Picked): { rect: Rect; alone: Picked }[] {
  const picked = topLevel(map, all);

  return [
    ...map.blocks
      .filter((one) => picked.blocks.includes(one.id))
      .map((one) => ({ rect: blockRect(one), alone: { ...noneSelected, blocks: [one.id] } })),
    ...map.zones
      .filter((one) => picked.zones.includes(one.id))
      .map((one) => ({ rect: zoneRect(one), alone: { ...noneSelected, zones: [one.id] } })),
  ];
}

/**
 * Lines up what is selected on one edge or centre of the box around it.
 *
 * @param map - The map.
 * @param picked - The selection.
 * @param how - Which edge or centre.
 * @returns The map with them lined up.
 */
export function alignItems(map: TopologyMapDocument, picked: Picked, how: Alignment): TopologyMapDocument {
  const items = itemsOf(map, picked);
  const box = around(items.map((one) => one.rect));
  let next = map;

  for (const { rect, alone } of items) {
    const dx =
      how === "left"
        ? box.x - rect.x
        : how === "right"
          ? box.x + box.width - rect.x - rect.width
          : how === "center"
            ? box.x + box.width / 2 - rect.x - rect.width / 2
            : 0;
    const dy =
      how === "top"
        ? box.y - rect.y
        : how === "bottom"
          ? box.y + box.height - rect.y - rect.height
          : how === "middle"
            ? box.y + box.height / 2 - rect.y - rect.height / 2
            : 0;

    next = moveItems(next, alone, dx, dy);
  }

  return next;
}

/**
 * Spreads what is selected evenly across the room between the first and the last, keeping those two where they are.
 *
 * @param map - The map.
 * @param picked - The selection, three items or more.
 * @param axis - Across or down.
 * @returns The map with even gaps.
 */
export function distributeItems(
  map: TopologyMapDocument,
  picked: Picked,
  axis: "horizontal" | "vertical",
): TopologyMapDocument {
  const across = axis === "horizontal";
  const start = (rect: Rect) => (across ? rect.x : rect.y);
  const length = (rect: Rect) => (across ? rect.width : rect.height);
  const items = itemsOf(map, picked).sort(
    (one, other) => start(one.rect) + length(one.rect) / 2 - start(other.rect) - length(other.rect) / 2,
  );

  if (items.length < 3) {
    return map;
  }

  const first = items[0]?.rect;
  const last = items[items.length - 1]?.rect;

  if (!first || !last) {
    return map;
  }

  const room = start(last) + length(last) - start(first);
  const gap = (room - items.reduce((sum, one) => sum + length(one.rect), 0)) / (items.length - 1);
  let at = start(first);
  let next = map;

  for (const { rect, alone } of items) {
    const by = Math.round(at - start(rect));
    next = moveItems(next, alone, across ? by : 0, across ? 0 : by);
    at += length(rect) + gap;
  }

  return next;
}

/**
 * Gives every selected block the size of the first one selected.
 *
 * @param map - The map.
 * @param picked - The selection.
 * @returns The map with them the same size.
 */
export function sameSize(map: TopologyMapDocument, picked: Picked): TopologyMapDocument {
  const key = map.blocks.find((one) => one.id === picked.blocks[0]);

  if (!key) {
    return map;
  }

  let next = map;

  for (const block of map.blocks.filter((one) => picked.blocks.includes(one.id) && one.id !== key.id)) {
    next = resizeBlock(next, block.id, { x: block.x, y: block.y, width: widthOf(key), height: heightOf(key) });
  }

  return next;
}

/**
 * Puts what is selected in a new zone around it. The new zone sits in the zone all of them shared, if they shared one.
 *
 * @param map - The map.
 * @param picked - The selection.
 * @param name - The new zone's name.
 * @returns The map and the new zone's ID.
 */
export function putInZone(
  map: TopologyMapDocument,
  all: Picked,
  name: string,
): { map: TopologyMapDocument; id: string } {
  const picked = topLevel(map, all);
  const box = selectionBounds(map, picked);
  const id = nextId("z", [
    ...map.zones.map((one) => one.id),
    ...map.blocks.map((one) => one.id),
    ...map.lines.map((one) => one.id),
  ]);
  const parents = new Set([
    ...map.blocks.filter((one) => picked.blocks.includes(one.id)).map((one) => one.zone),
    ...map.zones.filter((one) => picked.zones.includes(one.id)).map((one) => one.parent),
  ]);
  const parent = parents.size === 1 ? ([...parents][0] ?? null) : null;
  const x = Math.max(0, box.x - zoneInset);
  const y = Math.max(0, box.y - zoneHeading - zoneInset);
  const zone: TopologyZone = {
    id,
    name,
    kind: "plain",
    parent,
    x,
    y,
    width: Math.max(zoneMin.width, box.x + box.width + zoneInset - x),
    height: Math.max(zoneMin.height, box.y + box.height + zoneInset - y),
  };

  return {
    id,
    map: {
      ...map,
      zones: [...map.zones.map((one) => (picked.zones.includes(one.id) ? { ...one, parent: id } : one)), zone],
      blocks: map.blocks.map((one) => (picked.blocks.includes(one.id) ? { ...one, zone: id } : one)),
    },
  };
}

/** Blocks, zones, and the lines between them, copied to be pasted. */
export interface Copied {
  /** The zones, with what they hold. */
  zones: TopologyZone[];
  /** The blocks. */
  blocks: TopologyMapBlock[];
  /** The lines with both ends among the blocks. */
  lines: TopologyMapLine[];
}

/**
 * Copies what is selected: zones with what they hold, blocks, and the lines between the blocks copied.
 *
 * @param map - The map.
 * @param picked - The selection.
 * @returns What to paste.
 */
export function copyItems(map: TopologyMapDocument, picked: Picked): Copied {
  const { zones, blocks } = moving(map, picked);

  return {
    zones: map.zones.filter((one) => zones.has(one.id)),
    blocks: map.blocks.filter((one) => blocks.has(one.id)),
    lines: map.lines.filter((one) => blocks.has(one.from) && blocks.has(one.to)),
  };
}

/**
 * Pastes what was copied, moved by an offset, with new IDs. Copies are drawn only, as two blocks of one map cannot
 * stand for one thing; a copy's zone is the copy of its zone, or the zone it was in when that was not copied.
 *
 * @param map - The map.
 * @param copied - What was copied.
 * @param offset - How far from the originals, in map units.
 * @returns The map, and the copies as the new selection.
 */
export function pasteItems(
  map: TopologyMapDocument,
  copied: Copied,
  offset: { x: number; y: number },
): { map: TopologyMapDocument; pasted: Picked } {
  const taken = [
    ...map.zones.map((one) => one.id),
    ...map.blocks.map((one) => one.id),
    ...map.lines.map((one) => one.id),
  ];
  const ids = new Map<string, string>();
  const fresh = (prefix: string, old: string) => {
    const id = nextId(prefix, taken);
    taken.push(id);
    ids.set(old, id);

    return id;
  };

  const zones = copied.zones.map((zone) => ({ ...zone, id: fresh("z", zone.id) }));
  const blocks = copied.blocks.map((block) => ({ ...block, id: fresh("b", block.id) }));
  const zonesNow = new Set(map.zones.map((one) => one.id));
  const keep = (zone: string | null) => (zone === null ? null : (ids.get(zone) ?? (zonesNow.has(zone) ? zone : null)));

  const placedZones = zones.map((zone) => ({
    ...zone,
    parent: keep(zone.parent),
    x: zone.x + offset.x,
    y: zone.y + offset.y,
  }));
  const placedBlocks = blocks.map((block) => ({
    ...block,
    link: null,
    zone: keep(block.zone),
    x: block.x + offset.x,
    y: block.y + offset.y,
  }));
  const lines = copied.lines.map((line) => ({
    ...line,
    id: fresh("l", line.id),
    from: ids.get(line.from) ?? line.from,
    to: ids.get(line.to) ?? line.to,
  }));
  const topZones = placedZones.filter((zone) => !copied.zones.some((one) => ids.get(one.id) === zone.parent));

  return {
    map: {
      ...map,
      zones: [...map.zones, ...placedZones],
      blocks: [...map.blocks, ...placedBlocks],
      lines: [...map.lines, ...lines],
    },
    pasted: {
      ...noneSelected,
      zones: topZones.map((one) => one.id),
      blocks: placedBlocks
        .filter((one) => !one.zone || !placedZones.some((zone) => zone.id === one.zone))
        .map((one) => one.id),
    },
  };
}

/**
 * Where a dragged selection lands: its edges or centre snapped to another block's within reach, with a guide drawn
 * where they line up, or else its corner snapped to the grid. With snapping off the move is as dragged.
 *
 * @param map - The map.
 * @param picked - What is dragged.
 * @param dx - How far it was dragged right.
 * @param dy - How far it was dragged down.
 * @param snap - Whether to snap (Alt turns it off).
 * @returns The move to make and the guides to draw.
 */
export function snapMove(
  map: TopologyMapDocument,
  picked: Picked,
  dx: number,
  dy: number,
  snap: boolean,
): { dx: number; dy: number; guides: Guide[] } {
  if (!snap) {
    return { dx, dy, guides: [] };
  }

  const { blocks } = moving(map, picked);
  const box = selectionBounds(map, picked);
  const others = map.blocks.filter((one) => !blocks.has(one.id)).map(blockRect);
  const moved = { ...box, x: box.x + dx, y: box.y + dy };
  const guides: Guide[] = [];

  const snapAxis = (axis: "x" | "y"): number | null => {
    const start = axis === "x" ? moved.x : moved.y;
    const size = axis === "x" ? moved.width : moved.height;
    const mine = [start, start + size / 2, start + size];
    let best: { by: number; at: number } | null = null;

    for (const other of others) {
      const at0 = axis === "x" ? other.x : other.y;
      const length = axis === "x" ? other.width : other.height;

      for (const theirs of [at0, at0 + length / 2, at0 + length]) {
        for (const edge of mine) {
          const by = theirs - edge;

          if (Math.abs(by) <= snapReach && (best === null || Math.abs(by) < Math.abs(best.by))) {
            best = { by, at: theirs };
          }
        }
      }
    }

    if (!best) {
      return null;
    }

    const found = best;
    // The guide spans the moved selection and every block that lines up on it.
    const lined = others.filter((other) => {
      const at0 = axis === "x" ? other.x : other.y;
      const length = axis === "x" ? other.width : other.height;

      return [at0, at0 + length / 2, at0 + length].some((one) => Math.abs(one - found.at) < 0.5);
    });
    const span = around([
      { ...moved, x: moved.x + (axis === "x" ? found.by : 0), y: moved.y + (axis === "y" ? found.by : 0) },
      ...lined,
    ]);
    guides.push(
      axis === "x"
        ? { axis, at: found.at, from: span.y, to: span.y + span.height }
        : { axis, at: found.at, from: span.x, to: span.x + span.width },
    );

    return found.by;
  };

  const byX = snapAxis("x");
  const byY = snapAxis("y");
  const grid = (at: number) => Math.round(at / gridStep) * gridStep - at;

  return {
    dx: Math.round(dx + (byX ?? grid(moved.x))),
    dy: Math.round(dy + (byY ?? grid(moved.y))),
    guides,
  };
}

/**
 * What a box dragged on the map selects: the blocks it touches, and the zones it holds whole, so a box drawn inside a
 * zone never selects the zone around it.
 *
 * @param map - The map.
 * @param box - The box, in map units.
 * @returns The selection.
 */
export function itemsIn(map: TopologyMapDocument, box: Rect): Picked {
  return topLevel(map, {
    ...noneSelected,
    blocks: map.blocks.filter((one) => touches(box, blockRect(one))).map((one) => one.id),
    zones: map.zones.filter((one) => holds(box, zoneRect(one))).map((one) => one.id),
  });
}

/**
 * A selection without what its zones carry already: blocks and zones inside a selected zone go, so a tool moves each
 * thing once, with its zone.
 *
 * @param map - The map.
 * @param picked - The selection.
 * @returns The selection's outermost items, and its lines.
 */
export function topLevel(map: TopologyMapDocument, picked: Picked): Picked {
  const carried = new Set<string>();

  for (const id of picked.zones) {
    for (const inner of zoneAndInner(map, id)) {
      if (inner !== id) {
        carried.add(inner);
      }
    }
  }

  const zones = picked.zones.filter((id) => !carried.has(id));
  const within = new Set([...zones, ...carried]);

  return {
    ...picked,
    zones,
    blocks: picked.blocks.filter((id) => {
      const zone = map.blocks.find((one) => one.id === id)?.zone;

      return !zone || !within.has(zone);
    }),
  };
}

/**
 * The blocks that cover one another, in pairs, in the map's order.
 *
 * @param map - The map.
 * @returns The pairs of block IDs.
 */
export function overlapsOf(map: TopologyMapDocument): [string, string][] {
  const pairs: [string, string][] = [];

  map.blocks.forEach((one, index) => {
    for (const other of map.blocks.slice(index + 1)) {
      if (touches(blockRect(one), blockRect(other))) {
        pairs.push([one.id, other.id]);
      }
    }
  });

  return pairs;
}

/**
 * The blocks whose names hold a text, without case, in the map's order.
 *
 * @param map - The map.
 * @param text - What to look for.
 * @returns The blocks found; none for blank text.
 */
export function findBlocks(map: TopologyMapDocument, text: string): TopologyMapBlock[] {
  const wanted = text.trim().toLowerCase();

  return wanted ? map.blocks.filter((one) => one.name.toLowerCase().includes(wanted)) : [];
}
