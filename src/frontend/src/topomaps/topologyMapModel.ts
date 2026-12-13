import type {
  TopologyMapBlock,
  TopologyMapBlockKind,
  TopologyMapDocument,
  TopologyMapLine,
  TopologyMapLineKind,
  TopologyMapSuggestion,
  TopologyZone,
  TopologyZoneKind,
} from "../api/types";

/*
 * A topology map as people keep it (ADR 0078), changed only by the pure functions here: every edit makes a new
 * document, so the draft's Undo and Redo keep each step whole. Places are in map units, absolute on the map: a
 * block's place does not depend on its zone's, which is how the server's seed and the dependency map's additions
 * write them.
 */

/** A block card's width, in map units, as the server's seed places them. */
export const blockWidth = 170;

/** A block card's height, in map units, as the server's seed places them. */
export const blockHeight = 90;

/** The room between a zone's edge and the blocks inside it, in map units. */
export const zoneInset = 24;

/** The height of a zone's heading, in map units. */
export const zoneHeading = 40;

/** The smallest a zone may be resized to, so its name and a block still fit. */
export const zoneMin = { width: 140, height: 90 };

/** The room around everything on the map, in map units. */
const margin = 40;

/** The longest name the server keeps (TopologyMapRules.MaxName). */
export const maxName = 200;

/** The longest note the server keeps (TopologyMapRules.MaxNote). */
export const maxNote = 1000;

/** Every block kind, in the order the kind picker offers them. */
export const blockKinds: readonly TopologyMapBlockKind[] = [
  "service",
  "database",
  "host",
  "network",
  "outside",
  "vendor",
  "user",
  "check",
  "other",
];

/** Every zone kind, in the order the zone's kind picker offers them. */
export const zoneKinds: readonly TopologyZoneKind[] = ["plain", "environment", "network", "system"];

/** Every line kind, in the order the line's kind picker offers them. */
export const lineKinds: readonly TopologyMapLineKind[] = ["calls", "reads", "sends", "depends"];

/** A place and a size on the map, in map units. */
export interface Rect {
  /** Its left edge. */
  x: number;
  /** Its top edge. */
  y: number;
  /** Its width. */
  width: number;
  /** Its height. */
  height: number;
}

/**
 * A block's kind from the dependency map's block ID it is linked to, as the server's `TopologyMapSeed.KindOf` reads
 * it, so a block added from a suggestion wears the same icon as one the server added.
 *
 * @param link - The dependency map's block ID, such as `database:production:orders-db`.
 * @returns The kind.
 */
export function kindOfLink(link: string): TopologyMapBlockKind {
  switch (link.split(":", 1)[0]) {
    case "service":
      return "service";
    case "database":
      return "database";
    case "host":
      return "host";
    case "check":
      return "check";
    case "http":
    case "queue":
    case "outside":
      return "outside";
    default:
      return "other";
  }
}

/**
 * A new ID with a prefix that no other item of the map has.
 *
 * @param prefix - Such as "b" for blocks.
 * @param taken - The IDs in use.
 * @returns Such as `b12`.
 */
export function nextId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let number = used.size + 1;

  while (used.has(`${prefix}${number}`)) {
    number += 1;
  }

  return `${prefix}${number}`;
}

/** Every ID on the map, of any kind, so a new one never matches an old one. */
function idsOf(map: TopologyMapDocument): string[] {
  return [...map.zones.map((zone) => zone.id), ...map.blocks.map((block) => block.id), ...map.lines.map((l) => l.id)];
}

/**
 * What is wrong with a map before it is saved, in the server's words for the essentials (TopologyMapRules), or null.
 * The server checks again; this only spares a round trip for what a person can fix at once.
 *
 * @param map - The draft.
 * @returns The first problem, or null.
 */
export function problemOf(map: TopologyMapDocument): string | null {
  const named = (text: string, what: string) =>
    text.trim().length === 0
      ? `${what} needs a name.`
      : text.length > maxName
        ? `${what}'s name is longer than ${maxName} characters.`
        : null;

  const own = named(map.name, "The map");

  if (own) {
    return own;
  }

  for (const zone of map.zones) {
    const problem = named(zone.name, "A zone");

    if (problem) {
      return problem;
    }
  }

  const blocks = new Set<string>();
  const links = new Set<string>();

  for (const block of map.blocks) {
    const problem = named(block.name, "A block");

    if (problem) {
      return problem;
    }

    if (block.link && links.has(block.link)) {
      return `The block '${block.name}' is linked to a block another one on this map already stands for.`;
    }

    if (block.link) {
      links.add(block.link);
    }

    if ((block.note ?? "").length > maxNote) {
      return `The note of ${block.name} is longer than ${maxNote} characters.`;
    }

    blocks.add(block.id);
  }

  for (const line of map.lines) {
    if (!blocks.has(line.from) || !blocks.has(line.to) || line.from === line.to) {
      return "A line must join two different blocks on the map.";
    }
  }

  return null;
}

/**
 * A block's width: its own, or the standard card's (ADR 0080).
 *
 * @param block - The block.
 * @returns Its width, in map units.
 */
export function widthOf(block: TopologyMapBlock): number {
  return block.width ?? blockWidth;
}

/**
 * A block's height: its own, or the standard card's (ADR 0080).
 *
 * @param block - The block.
 * @returns Its height, in map units.
 */
export function heightOf(block: TopologyMapBlock): number {
  return block.height ?? blockHeight;
}

/** A block's box on the map. */
export function blockRect(block: TopologyMapBlock): Rect {
  return { x: block.x, y: block.y, width: widthOf(block), height: heightOf(block) };
}

/**
 * The zones inside a zone, at any depth, with the zone itself.
 *
 * @param map - The map.
 * @param id - The zone.
 * @returns Their IDs.
 */
export function zoneAndInner(map: TopologyMapDocument, id: string): Set<string> {
  const found = new Set([id]);
  let grew = true;

  while (grew) {
    grew = false;

    for (const zone of map.zones) {
      if (zone.parent && found.has(zone.parent) && !found.has(zone.id)) {
        found.add(zone.id);
        grew = true;
      }
    }
  }

  return found;
}

/**
 * The innermost zone that holds a point, as a dropped block's centre: the smallest of those around it.
 *
 * @param map - The map.
 * @param point - The point, in map units.
 * @returns The zone's ID, or null when no zone holds it.
 */
export function zoneAt(map: TopologyMapDocument, point: { x: number; y: number }, except?: string): string | null {
  const around = map.zones
    .filter((zone) => zone.id !== except)
    .filter(
      (zone) =>
        point.x >= zone.x && point.x <= zone.x + zone.width && point.y >= zone.y && point.y <= zone.y + zone.height,
    )
    .sort((one, other) => one.width * one.height - other.width * other.height);

  return around[0]?.id ?? null;
}

/**
 * Moves a block, never past the map's top or left edge, into the zone its centre is dropped in.
 *
 * @param map - The map.
 * @param id - The block.
 * @param dx - How far right, in map units.
 * @param dy - How far down, in map units.
 * @returns The map with the block moved.
 */
export function moveBlock(map: TopologyMapDocument, id: string, dx: number, dy: number): TopologyMapDocument {
  const blocks = map.blocks.map((block) => {
    if (block.id !== id) {
      return block;
    }

    const x = Math.max(0, Math.round(block.x + dx));
    const y = Math.max(0, Math.round(block.y + dy));

    return { ...block, x, y, zone: zoneAt(map, { x: x + widthOf(block) / 2, y: y + heightOf(block) / 2 }) };
  });

  return { ...map, blocks };
}

/**
 * Moves a zone with the zones and blocks inside it, so a zone carries what it holds.
 *
 * @param map - The map.
 * @param id - The zone.
 * @param dx - How far right, in map units.
 * @param dy - How far down, in map units.
 * @returns The map with the zone and its contents moved.
 */
export function moveZone(map: TopologyMapDocument, id: string, dx: number, dy: number): TopologyMapDocument {
  const zone = map.zones.find((one) => one.id === id);

  if (!zone) {
    return map;
  }

  // Never past the top or left edge: the whole zone moves by the same, smaller step.
  const by = { x: Math.round(Math.max(dx, -zone.x)), y: Math.round(Math.max(dy, -zone.y)) };
  const inner = zoneAndInner(map, id);

  return {
    ...map,
    zones: map.zones.map((one) => (inner.has(one.id) ? { ...one, x: one.x + by.x, y: one.y + by.y } : one)),
    blocks: map.blocks.map((block) =>
      block.zone && inner.has(block.zone) ? { ...block, x: block.x + by.x, y: block.y + by.y } : block,
    ),
  };
}

/**
 * Resizes a zone from its bottom right corner, never smaller than a name and a block need.
 *
 * @param map - The map.
 * @param id - The zone.
 * @param width - Its new width.
 * @param height - Its new height.
 * @returns The map with the zone resized.
 */
export function resizeZone(map: TopologyMapDocument, id: string, width: number, height: number): TopologyMapDocument {
  return {
    ...map,
    zones: map.zones.map((zone) =>
      zone.id === id
        ? {
            ...zone,
            width: Math.round(Math.max(zoneMin.width, width)),
            height: Math.round(Math.max(zoneMin.height, height)),
          }
        : zone,
    ),
  };
}

/** The right edge of everything on the map, where a new item goes so it covers nothing. */
function rightEdge(map: TopologyMapDocument): number {
  return Math.max(
    0,
    ...map.zones.map((zone) => zone.x + zone.width),
    ...map.blocks.map((block) => block.x + widthOf(block)),
  );
}

/**
 * Adds a drawn-only block to the right of everything, so it covers nothing; the person moves it where it belongs.
 *
 * @param map - The map.
 * @param kind - Its kind.
 * @param name - Its name.
 * @returns The map and the new block's ID.
 */
export function addBlock(
  map: TopologyMapDocument,
  kind: TopologyMapBlockKind,
  name: string,
): { map: TopologyMapDocument; id: string } {
  const id = nextId("b", idsOf(map));
  const block: TopologyMapBlock = {
    id,
    name,
    kind,
    link: null,
    zone: null,
    x: rightEdge(map) + margin,
    y: margin,
    criticality: null,
    note: null,
  };

  return { map: { ...map, blocks: [...map.blocks, block] }, id };
}

/**
 * Adds an empty zone to the right of everything.
 *
 * @param map - The map.
 * @param name - Its name.
 * @param kind - Its kind.
 * @returns The map and the new zone's ID.
 */
export function addZone(
  map: TopologyMapDocument,
  name: string,
  kind: TopologyZoneKind = "plain",
): { map: TopologyMapDocument; id: string } {
  const id = nextId("z", idsOf(map));
  const zone: TopologyZone = {
    id,
    name,
    kind,
    parent: null,
    x: rightEdge(map) + margin,
    y: 0,
    width: blockWidth + zoneInset * 2,
    height: zoneHeading + blockHeight + zoneInset * 2,
  };

  return { map: { ...map, zones: [...map.zones, zone] }, id };
}

/**
 * Adds a line between two blocks; a line needs two different blocks, and one already drawn the same way is not drawn
 * twice.
 *
 * @param map - The map.
 * @param from - The block it starts from.
 * @param to - The block it goes to.
 * @param kind - What it stands for.
 * @returns The map and the line's ID, or the reason it cannot be drawn.
 */
export function addLine(
  map: TopologyMapDocument,
  from: string,
  to: string,
  kind: TopologyMapLineKind = "calls",
): { map: TopologyMapDocument; id: string } | { problem: string } {
  if (from === to) {
    return { problem: "A line must join two different blocks." };
  }

  const same = map.lines.find((line) => line.from === from && line.to === to);

  if (same) {
    return { problem: "These blocks are joined by a line already." };
  }

  const id = nextId("l", idsOf(map));
  const line: TopologyMapLine = { id, from, to, kind, criticality: null, note: null };

  return { map: { ...map, lines: [...map.lines, line] }, id };
}

/**
 * Takes a block off the map with its lines.
 *
 * @param map - The map.
 * @param id - The block.
 * @returns The map without it.
 */
export function removeBlock(map: TopologyMapDocument, id: string): TopologyMapDocument {
  return {
    ...map,
    blocks: map.blocks.filter((block) => block.id !== id),
    lines: map.lines.filter((line) => line.from !== id && line.to !== id),
  };
}

/**
 * Takes a zone off the map; what it held stays where it is, in the zone around it.
 *
 * @param map - The map.
 * @param id - The zone.
 * @returns The map without it.
 */
export function removeZone(map: TopologyMapDocument, id: string): TopologyMapDocument {
  const parent = map.zones.find((zone) => zone.id === id)?.parent ?? null;

  return {
    ...map,
    zones: map.zones.filter((zone) => zone.id !== id).map((zone) => (zone.parent === id ? { ...zone, parent } : zone)),
    blocks: map.blocks.map((block) => (block.zone === id ? { ...block, zone: parent } : block)),
  };
}

/**
 * Takes a line off the map.
 *
 * @param map - The map.
 * @param id - The line.
 * @returns The map without it.
 */
export function removeLine(map: TopologyMapDocument, id: string): TopologyMapDocument {
  return { ...map, lines: map.lines.filter((line) => line.id !== id) };
}

/**
 * Changes a block's own fields: its name, kind, link, zone, criticality, or note.
 *
 * @param map - The map.
 * @param id - The block.
 * @param change - The fields to change.
 * @returns The map with the block changed.
 */
export function changeBlock(
  map: TopologyMapDocument,
  id: string,
  change: Partial<Omit<TopologyMapBlock, "id" | "x" | "y">>,
): TopologyMapDocument {
  return { ...map, blocks: map.blocks.map((block) => (block.id === id ? { ...block, ...change } : block)) };
}

/**
 * Changes a zone's name or kind.
 *
 * @param map - The map.
 * @param id - The zone.
 * @param change - The fields to change.
 * @returns The map with the zone changed.
 */
export function changeZone(
  map: TopologyMapDocument,
  id: string,
  change: Partial<Pick<TopologyZone, "name" | "kind">>,
): TopologyMapDocument {
  return { ...map, zones: map.zones.map((zone) => (zone.id === id ? { ...zone, ...change } : zone)) };
}

/**
 * Changes a line's kind, criticality, or note.
 *
 * @param map - The map.
 * @param id - The line.
 * @param change - The fields to change.
 * @returns The map with the line changed.
 */
export function changeLine(
  map: TopologyMapDocument,
  id: string,
  change: Partial<Pick<TopologyMapLine, "kind" | "criticality" | "note">>,
): TopologyMapDocument {
  return { ...map, lines: map.lines.map((line) => (line.id === id ? { ...line, ...change } : line)) };
}

/** A dependency map line's kind as a topology line's kind: calls unless it names one a topology line has. */
function lineKindOf(kind: string): TopologyMapLineKind {
  return (lineKinds as readonly string[]).includes(kind) ? (kind as TopologyMapLineKind) : "calls";
}

/**
 * The block one end of a suggestion stands as on the map: the one the server named, or one linked to it since, as a
 * block added from another suggestion in the same edit.
 *
 * @param map - The map.
 * @param named - The block the server named for this end, or null when it was not on the map.
 * @param link - The dependency map's block of this end.
 * @returns The block's ID, or null when it is not on the map.
 */
export function endBlockOf(map: TopologyMapDocument, named: string | null, link: string): string | null {
  if (named && map.blocks.some((block) => block.id === named)) {
    return named;
  }

  return map.blocks.find((block) => block.link === link)?.id ?? null;
}

/**
 * Whether the map draws a suggested dependency already: a line from the caller's block to the called block's. A draft
 * that added it is no longer offered it.
 *
 * @param map - The map.
 * @param suggestion - The dependency seen.
 * @returns Whether it is drawn.
 */
export function drawnIn(map: TopologyMapDocument, suggestion: TopologyMapSuggestion): boolean {
  const from = endBlockOf(map, suggestion.fromBlock, suggestion.from);
  const to = endBlockOf(map, suggestion.toBlock, suggestion.to);

  return from !== null && to !== null && map.lines.some((line) => line.from === from && line.to === to);
}

/**
 * Whether a suggestion is still offered on a draft: not drawn, and the block it was seen from, the caller or the
 * called block on the map, not deleted since.
 *
 * @param map - The draft.
 * @param suggestion - The dependency seen.
 * @returns Whether to offer it.
 */
export function offered(map: TopologyMapDocument, suggestion: TopologyMapSuggestion): boolean {
  const anchor = suggestion.fromBlock ?? suggestion.toBlock;

  return !drawnIn(map, suggestion) && (anchor === null || map.blocks.some((block) => block.id === anchor));
}

/**
 * A free place for a new standard card near a point: the point itself, or the first place below it that no block
 * covers, with a gap, so a block added from a suggestion is never hidden under another.
 *
 * @param map - The map.
 * @param x - The place wanted, left.
 * @param y - The place wanted, top.
 * @returns The free place.
 */
export function freePlace(map: TopologyMapDocument, x: number, y: number): { x: number; y: number } {
  const gap = 16;
  const left = Math.max(0, x);
  const covered = (top: number) =>
    map.blocks.some(
      (block) =>
        left < block.x + widthOf(block) + gap &&
        block.x < left + blockWidth + gap &&
        top < block.y + heightOf(block) + gap &&
        block.y < top + blockHeight + gap,
    );
  let top = Math.max(0, y);

  // One card and a gap at a time; there are finitely many blocks, so this ends.
  while (covered(top)) {
    top += blockHeight + gap;
  }

  return { x: left, y: top };
}

/**
 * A block linked to one end of a suggestion, placed beside the block on the other end: right of a caller, left of a
 * block called, in the first free place.
 */
function endBlock(
  map: TopologyMapDocument,
  link: string,
  name: string,
  beside: TopologyMapBlock | undefined,
  side: "right" | "left",
): TopologyMapBlock {
  const step = blockWidth + 60;
  const wanted = beside
    ? { x: side === "right" ? beside.x + widthOf(beside) + 60 : beside.x - step, y: beside.y }
    : { x: rightEdge(map) + 60, y: margin };
  const { x, y } = freePlace(map, wanted.x, wanted.y);

  return {
    id: nextId("b", idsOf(map)),
    name,
    kind: kindOfLink(link),
    link,
    zone: zoneAt(map, { x: x + blockWidth / 2, y: y + blockHeight / 2 }),
    x,
    y,
    criticality: null,
    note: null,
  };
}

/**
 * Draws a suggested dependency on the map: a line between the two blocks, and when one end is not on the map, a block
 * linked to it beside the other, in the first free place, so the person sees where it went and can move it. Drawing
 * it twice changes nothing, and neither does drawing it when the draft deleted the block it was seen from.
 *
 * @param map - The map.
 * @param suggestion - The dependency seen.
 * @returns The map with it drawn, or the same map when it is drawn already or no longer offered.
 */
export function acceptSuggestion(map: TopologyMapDocument, suggestion: TopologyMapSuggestion): TopologyMapDocument {
  if (!offered(map, suggestion)) {
    return map;
  }

  let next = map;
  let from = endBlockOf(map, suggestion.fromBlock, suggestion.from);
  let to = endBlockOf(map, suggestion.toBlock, suggestion.to);

  if (!to) {
    const block = endBlock(
      next,
      suggestion.to,
      suggestion.toName,
      next.blocks.find((one) => one.id === from),
      "right",
    );
    next = { ...next, blocks: [...next.blocks, block] };
    to = block.id;
  }

  if (!from) {
    const block = endBlock(
      next,
      suggestion.from,
      suggestion.fromName,
      next.blocks.find((one) => one.id === to),
      "left",
    );
    next = { ...next, blocks: [...next.blocks, block] };
    from = block.id;
  }

  const added = addLine(next, from, to, lineKindOf(suggestion.kind));

  return "map" in added ? added.map : next;
}

/**
 * Dismisses a suggestion for this map: the dependency map's line is kept among the dismissed and not suggested again.
 *
 * @param map - The map.
 * @param edge - The dependency map's line ID.
 * @returns The map with it dismissed.
 */
export function dismissSuggestion(map: TopologyMapDocument, edge: string): TopologyMapDocument {
  const dismissed = map.dismissed ?? [];

  return dismissed.includes(edge) ? map : { ...map, dismissed: [...dismissed, edge] };
}

/**
 * How big the map is, in map units: to the right and bottom edges of what it holds, with a margin, and never smaller
 * than a block, so an empty map still draws.
 *
 * @param map - The map.
 * @returns Its width and height.
 */
export function extentOf(map: TopologyMapDocument): { width: number; height: number } {
  const right = Math.max(
    blockWidth,
    ...map.zones.map((z) => z.x + z.width),
    ...map.blocks.map((b) => b.x + widthOf(b)),
  );
  const bottom = Math.max(
    blockHeight,
    ...map.zones.map((z) => z.y + z.height),
    ...map.blocks.map((b) => b.y + heightOf(b)),
  );

  return { width: right + margin, height: bottom + margin };
}

/** A line's curve between two cards, and its middle, where its pill sits. */
export interface Curve {
  /** The SVG path. */
  d: string;
  /** The middle of the curve. */
  mid: { x: number; y: number };
}

/**
 * A curve from one card to another: from the side that faces the other card, right to left when one is beside the
 * other, bottom to top when one is under the other.
 *
 * @param from - The card it starts from.
 * @param to - The card it goes to.
 * @returns The path and its middle.
 */
export function curveBetween(from: Rect, to: Rect): Curve {
  const beside = to.x >= from.x + from.width + 10 || to.x + to.width + 10 <= from.x;
  let start: { x: number; y: number };
  let end: { x: number; y: number };
  let c1: { x: number; y: number };
  let c2: { x: number; y: number };

  if (beside) {
    const right = to.x > from.x;
    start = { x: right ? from.x + from.width : from.x, y: from.y + from.height / 2 };
    end = { x: right ? to.x : to.x + to.width, y: to.y + to.height / 2 };
    const bend = Math.max(30, Math.abs(end.x - start.x) / 2);
    c1 = { x: start.x + (right ? bend : -bend), y: start.y };
    c2 = { x: end.x + (right ? -bend : bend), y: end.y };
  } else {
    const down = to.y > from.y;
    start = { x: from.x + from.width / 2, y: down ? from.y + from.height : from.y };
    end = { x: to.x + to.width / 2, y: down ? to.y : to.y + to.height };
    const bend = Math.max(20, Math.abs(end.y - start.y) / 2);
    c1 = { x: start.x, y: start.y + (down ? bend : -bend) };
    c2 = { x: end.x, y: end.y + (down ? -bend : bend) };
  }

  // The middle of a cubic curve, at t = 0.5.
  const mid = {
    x: (start.x + 3 * c1.x + 3 * c2.x + end.x) / 8,
    y: (start.y + 3 * c1.y + 3 * c2.y + end.y) / 8,
  };

  return { d: `M${start.x} ${start.y} C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${end.x} ${end.y}`, mid };
}
