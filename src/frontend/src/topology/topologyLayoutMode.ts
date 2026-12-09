import type { Topology, TopologyCatalog, TopologyLayout } from "../api/types";
import { arrange, rearrange, type GroupBy } from "./arrangement";
import { applyCatalog } from "./topologyCatalog";

/** Every grouping the map and the city keep an arrangement for (ADR 0073). */
const groupings: GroupBy[] = ["system", "host", "environment"];

/** How each layout is offered in the Layout menu (ADR 0074), in the menu's order. */
export const layouts: { id: TopologyLayout; name: string; says: string }[] = [
  {
    id: "fixed",
    name: "Fixed",
    says: "The map stays as arranged. Telemetry never adds, moves or removes a block; health and figures stay live.",
  },
  {
    id: "fixed-new",
    name: "Fixed, new allowed",
    says: "As arranged, and a block seen for the first time takes a free place, marked New, without moving the others.",
  },
  {
    id: "open",
    name: "Open",
    says: "Drawn from what arrives. Every block keeps the place it was given; a quiet one fades for 7 days, then goes.",
  },
];

/**
 * The name of a layout, as the Layout menu says it.
 *
 * @param layout - The layout; left out means open.
 * @returns Such as "Fixed, new allowed".
 */
export function layoutName(layout: TopologyLayout | undefined): string {
  return layouts.find((one) => one.id === (layout ?? "open"))?.name ?? "Open";
}

/** The arrangement of a grouping as the map draws it, with every block it may draw. */
function drawn(map: Topology, catalog: TopologyCatalog, grouping: GroupBy) {
  return arrange({ ...applyCatalog(map, catalog), layout: "open" }, grouping, { hostsAsFrames: grouping === "host" });
}

/**
 * The catalog with a new layout (ADR 0074). A fixed layout places every group and block of every grouping where it
 * stands, so the drawing kept is the one the Admin sees; opening the map keeps the places as they are.
 *
 * @param catalog - The catalog as read.
 * @param map - The map as drawn, with every block of the window.
 * @param layout - The layout chosen.
 * @returns The catalog to save.
 */
export function withLayout(catalog: TopologyCatalog, map: Topology, layout: TopologyLayout): TopologyCatalog {
  if (layout === "open") {
    return { ...catalog, layout };
  }

  let next = catalog;

  for (const grouping of groupings) {
    next = keepingOthers(next, rearrange(next, drawn(map, next, grouping), {}), grouping);
  }

  return { ...next, layout };
}

/**
 * The places after a change to a grouping, with the places it did not draw kept as they were: blocks and groups of
 * other environments, hidden blocks, and quiet ones the map no longer answers keep where an Admin put them.
 *
 * @param before - The catalog before the change.
 * @param after - The catalog after it, with the grouping's places as drawn.
 * @param grouping - The grouping changed.
 * @returns The catalog after the change, with the others' places.
 */
function keepingOthers(before: TopologyCatalog, after: TopologyCatalog, grouping: GroupBy): TopologyCatalog {
  const blocks = new Set((after.blockPlaces ?? []).filter((one) => one.grouping === grouping).map((one) => one.id));
  const groups = new Set((after.groupPlaces ?? []).filter((one) => one.grouping === grouping).map((one) => one.id));

  return {
    ...after,
    blockPlaces: [
      ...(after.blockPlaces ?? []),
      ...(before.blockPlaces ?? []).filter((one) => one.grouping === grouping && !blocks.has(one.id)),
    ],
    groupPlaces: [
      ...(after.groupPlaces ?? []),
      ...(before.groupPlaces ?? []).filter((one) => one.grouping === grouping && !groups.has(one.id)),
    ],
  };
}

/**
 * Places blocks where they stand now, in every grouping already arranged, and nothing else (ADR 0074): Keep it here
 * for a new block, and Add to the map for one left off a fixed map. A group nobody placed that they stand in is placed
 * with them.
 *
 * @param catalog - The catalog as read.
 * @param map - The map as drawn, with every block of the window.
 * @param ids - The blocks to place.
 * @returns The catalog to save.
 */
export function placeBlocks(catalog: TopologyCatalog, map: Topology, ids: string[]): TopologyCatalog {
  const adding = new Set(ids);
  let next = catalog;

  for (const grouping of groupings) {
    const before = (next.blockPlaces ?? []).filter((one) => one.grouping === grouping);
    const groupsBefore = (next.groupPlaces ?? []).filter((one) => one.grouping === grouping);

    if (before.length === 0 && groupsBefore.length === 0) {
      continue;
    }

    const spots = rearrange(next, drawn(map, next, grouping), {});
    const placed = new Set(before.map((one) => one.id));
    const blocks = (spots.blockPlaces ?? []).filter(
      (one) => one.grouping === grouping && (placed.has(one.id) || adding.has(one.id)),
    );
    const groupIds = new Set(groupsBefore.map((one) => one.id));
    const groups = [
      ...groupsBefore,
      ...(spots.groupPlaces ?? []).filter(
        (one) => one.grouping === grouping && !groupIds.has(one.id) && blocks.some((block) => block.group === one.id),
      ),
    ];

    next = keepingOthers(
      next,
      {
        ...next,
        blockPlaces: [...(next.blockPlaces ?? []).filter((one) => one.grouping !== grouping), ...blocks],
        groupPlaces: [...(next.groupPlaces ?? []).filter((one) => one.grouping !== grouping), ...groups],
      },
      grouping,
    );
  }

  return next;
}
