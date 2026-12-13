import type {
  TopologyMapBlockState,
  TopologyMapDocument,
  TopologyMapLineState,
  TopologyMapMatch,
  TopologyMapSuggestion,
} from "../api/types";
import { acceptSuggestion, blockRect, endBlockOf, offered } from "./topologyMapModel";
import { noneSelected, overlapsOf, type Picked } from "./topologyMapTools";

/*
 * What a topology map can learn from telemetry (ADR 0080): the dependencies seen that it does not draw, the blocks it
 * draws that are named like blocks seen, and what looks wrong on it. Pure functions, so each change is one step of
 * the draft's Undo; nothing changes the map without a click.
 */

/** A dependency seen between two blocks on the map that it does not draw, to draw dashed on the canvas. */
export interface SeenLine {
  /** The suggestion it keeps when clicked. */
  suggestion: TopologyMapSuggestion;
  /** The calling block on the map. */
  from: string;
  /** The block called. */
  to: string;
}

/**
 * The dependencies seen between two blocks the map has, still offered on it: drawn dashed on the canvas while
 * editing, each kept with a click.
 *
 * @param map - The map or its draft.
 * @param suggestions - What the server suggested.
 * @returns The lines, with the blocks at their ends.
 */
export function seenLines(map: TopologyMapDocument, suggestions: readonly TopologyMapSuggestion[]): SeenLine[] {
  return suggestions.flatMap((suggestion) => {
    if ((map.dismissed ?? []).includes(suggestion.edge) || !offered(map, suggestion)) {
      return [];
    }

    const from = endBlockOf(map, suggestion.fromBlock, suggestion.from);
    const to = endBlockOf(map, suggestion.toBlock, suggestion.to);

    return from && to ? [{ suggestion, from, to }] : [];
  });
}

/**
 * The dependencies seen whose other end is not on the map, still offered: Add brings the block in with its line.
 *
 * @param map - The map or its draft.
 * @param suggestions - What the server suggested.
 * @returns The suggestions.
 */
export function missingEnds(
  map: TopologyMapDocument,
  suggestions: readonly TopologyMapSuggestion[],
): TopologyMapSuggestion[] {
  return suggestions.filter(
    (suggestion) =>
      !(map.dismissed ?? []).includes(suggestion.edge) &&
      offered(map, suggestion) &&
      (endBlockOf(map, suggestion.fromBlock, suggestion.from) === null ||
        endBlockOf(map, suggestion.toBlock, suggestion.to) === null),
  );
}

/**
 * Draws every suggestion given, each as Add would, as one change.
 *
 * @param map - The map or its draft.
 * @param suggestions - The suggestions to draw.
 * @returns The map with them drawn.
 */
export function acceptAll(
  map: TopologyMapDocument,
  suggestions: readonly TopologyMapSuggestion[],
): TopologyMapDocument {
  return suggestions.reduce((next, suggestion) => acceptSuggestion(next, suggestion), map);
}

/**
 * The matches the server found that still hold on the draft: the block is there and drawn only, and no block of the
 * map stands for that link yet.
 *
 * @param map - The map or its draft.
 * @param matches - What the server matched by name.
 * @returns The matches to offer.
 */
export function linkable(map: TopologyMapDocument, matches: readonly TopologyMapMatch[]): TopologyMapMatch[] {
  const links = new Set(map.blocks.map((one) => one.link).filter(Boolean));

  return matches.filter(
    (match) => !links.has(match.link) && map.blocks.some((one) => one.id === match.block && one.link === null),
  );
}

/**
 * Links every block the server matched by name that still holds, as one change.
 *
 * @param map - The map or its draft.
 * @param matches - The matches to link.
 * @returns The map with them linked.
 */
export function linkMatches(map: TopologyMapDocument, matches: readonly TopologyMapMatch[]): TopologyMapDocument {
  const links = new Map(linkable(map, matches).map((match) => [match.block, match.link]));

  return links.size === 0
    ? map
    : {
        ...map,
        blocks: map.blocks.map((one) => (links.has(one.id) ? { ...one, link: links.get(one.id) ?? null } : one)),
      };
}

/** Something that looks wrong on the map, with what to select to show it. */
export interface Finding {
  /**
   * What kind: cards on one another, a block outside its zone, a linked block that saw nothing, a line between linked
   * blocks with no calls.
   */
  kind: "overlap" | "outside" | "unseen" | "silent";
  /** What it means, in a sentence. */
  text: string;
  /** What Show them selects. */
  picked: Picked;
}

/**
 * Checks the map for what looks wrong (ADR 0080): cards on one another, blocks drawn outside the zone they are in,
 * linked blocks that saw nothing in the range, and lines between linked blocks with no calls seen.
 *
 * @param map - The map or its draft.
 * @param states - How each block and line stands over the range.
 * @param states.blocks - The blocks, by ID.
 * @param states.lines - The lines, by ID.
 * @returns What was found, one finding per kind, in that order.
 */
export function checkMap(
  map: TopologyMapDocument,
  states: { blocks: ReadonlyMap<string, TopologyMapBlockState>; lines: ReadonlyMap<string, TopologyMapLineState> },
): Finding[] {
  const found: Finding[] = [];
  const names = new Map(map.blocks.map((one) => [one.id, one.name]));
  const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

  const pairs = overlapsOf(map);

  if (pairs.length > 0) {
    found.push({
      kind: "overlap",
      text: `${plural(pairs.length, "pair of cards covers", "pairs of cards cover")} one another, such as ${names.get(pairs[0]?.[0] ?? "")} and ${names.get(pairs[0]?.[1] ?? "")}.`,
      picked: { ...noneSelected, blocks: [...new Set(pairs.flat())] },
    });
  }

  const zones = new Map(map.zones.map((one) => [one.id, one]));
  const outside = map.blocks.filter((block) => {
    const zone = block.zone ? zones.get(block.zone) : undefined;

    if (!zone) {
      return false;
    }

    const rect = blockRect(block);
    const middle = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };

    return middle.x < zone.x || middle.y < zone.y || middle.x > zone.x + zone.width || middle.y > zone.y + zone.height;
  });

  if (outside.length > 0) {
    found.push({
      kind: "outside",
      text: `${plural(outside.length, "block is", "blocks are")} drawn outside the zone they are in, such as ${outside[0]?.name}.`,
      picked: { ...noneSelected, blocks: outside.map((one) => one.id) },
    });
  }

  const unseen = map.blocks.filter((one) => one.link && states.blocks.get(one.id)?.state === "unseen");

  if (unseen.length > 0) {
    found.push({
      kind: "unseen",
      text: `${plural(unseen.length, "linked block", "linked blocks")} saw no telemetry in this range, such as ${unseen[0]?.name}. Is the link right?`,
      picked: { ...noneSelected, blocks: unseen.map((one) => one.id) },
    });
  }

  const linked = new Set(map.blocks.filter((one) => one.link).map((one) => one.id));
  const silent = map.lines.filter(
    (line) => linked.has(line.from) && linked.has(line.to) && states.lines.get(line.id)?.seen !== true,
  );

  if (silent.length > 0) {
    const first = silent[0];
    found.push({
      kind: "silent",
      text: `${plural(silent.length, "line between linked blocks", "lines between linked blocks")} saw no calls in this range, such as ${names.get(first?.from ?? "")} → ${names.get(first?.to ?? "")}.`,
      picked: { ...noneSelected, lines: silent.map((one) => one.id) },
    });
  }

  return found;
}
