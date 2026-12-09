import type { Topology, TopologyBlockPlace, TopologyCatalog, TopologyPoint } from "../api/types";
import { arrange, cardOf, forgetArrangement, groupHead, groupPad, type GroupBy } from "./arrangement";
import type { PlacedNode } from "./topologyLayout";

/**
 * How Arrange lays the map out again (VEY-169): back to the layout's own columns, or every block pinned in a
 * waterfall, a star around one block, or a grid.
 */
export type ArrangeStyle = "automatic" | "waterfall" | "star" | "grid";

/** The styles Arrange offers, with what each does, in the order its menu lists them. */
export const arrangeStyles: { style: ArrangeStyle; label: string; help: string }[] = [
  { style: "automatic", label: "Automatic", help: "Every group in rows and every block in its columns again." },
  { style: "waterfall", label: "Waterfall", help: "Callers above what they call, top to bottom." },
  { style: "star", label: "Star", help: "The selected block in the middle, its neighbours around it." },
  { style: "grid", label: "Grid", help: "Every block in even rows, in the layout's order." },
];

/** The room between two cards side by side, and between two rows, in map units: enough for an edge's label. */
const gapAcross = 48;
const gapDown = 84;

/**
 * Lays one grouping out again in one style, for the map and the city alike (VEY-224). Automatic forgets every place, so
 * groups stand in rows and blocks in their columns again. The others lay each group's blocks out in the style inside
 * the group, and let the groups stand in rows around them; each block can still be moved by hand.
 *
 * @param catalog - The edit copy of the catalog.
 * @param map - The map as it is drawn, with the edit's catalog.
 * @param groupBy - The grouping to lay out.
 * @param style - How to lay it out.
 * @param centre - For a star, the block in the middle of its group; without one, the block with the most lines.
 * @returns The changed copy.
 */
export function arrangeCatalog(
  catalog: TopologyCatalog,
  map: Topology,
  groupBy: GroupBy,
  style: ArrangeStyle,
  centre: string | null,
): TopologyCatalog {
  const fresh = forgetArrangement(catalog, groupBy);

  if (style === "automatic") {
    return fresh;
  }

  const auto = arrange({ ...map, groupPlaces: [], blockPlaces: [] }, groupBy, { hostsAsFrames: true });
  const byId = new Map(map.nodes.map((node) => [node.id, node]));
  const blockPlaces: TopologyBlockPlace[] = [];

  for (const group of auto.groups) {
    const ordered: PlacedNode[] = group.members
      .flatMap((id) => {
        const block = auto.blocks.get(id);
        const node = byId.get(id);

        return block && node
          ? [
              {
                node,
                x: block.x,
                y: block.y,
                width: block.width,
                height: block.height,
                level: Math.round((block.x - group.x) / 220),
                slot: Math.round((block.y - group.y) / 110),
              },
            ]
          : [];
      })
      .sort((a, b) => a.level - b.level || a.slot - b.slot || a.y - b.y);

    if (ordered.length === 0) {
      continue;
    }

    const places =
      style === "waterfall"
        ? waterfall(ordered)
        : style === "grid"
          ? grid(ordered)
          : star(map, ordered, ordered.some((one) => one.node.id === centre) ? centre : null, groupBy);

    for (const [id, place] of normalised(places, ordered)) {
      blockPlaces.push({ grouping: groupBy, id, group: group.id, x: Math.round(place.x), y: Math.round(place.y) });
    }
  }

  return { ...fresh, blockPlaces: [...(fresh.blockPlaces ?? []), ...blockPlaces] };
}

/** Each column of the layout becomes a row, top to bottom, each row centred under the widest. */
function waterfall(ordered: PlacedNode[]): Map<string, TopologyPoint> {
  const rows = [...new Set(ordered.map((one) => one.level))].map((level) =>
    ordered.filter((one) => one.level === level),
  );
  const widthOf = (row: PlacedNode[]) =>
    row.reduce((sum, one) => sum + cardOf(one.node).width, 0) + gapAcross * (row.length - 1);
  const widest = Math.max(...rows.map(widthOf));
  const places = new Map<string, TopologyPoint>();
  let y = 0;

  for (const row of rows) {
    let x = (widest - widthOf(row)) / 2;

    for (const one of row) {
      places.set(one.node.id, { x, y });
      x += cardOf(one.node).width + gapAcross;
    }

    y += Math.max(...row.map((one) => cardOf(one.node).height)) + gapDown;
  }

  return places;
}

/** Even rows of cells as large as the largest card, about half as many rows as columns. */
function grid(ordered: PlacedNode[]): Map<string, TopologyPoint> {
  const columns = Math.max(1, Math.ceil(Math.sqrt(ordered.length * 1.6)));
  const cellWidth = Math.max(...ordered.map((one) => cardOf(one.node).width)) + gapAcross;
  const cellHeight = Math.max(...ordered.map((one) => cardOf(one.node).height)) + gapDown;

  return new Map(
    ordered.map((one, index) => [
      one.node.id,
      { x: (index % columns) * cellWidth, y: Math.floor(index / columns) * cellHeight },
    ]),
  );
}

/**
 * One block in the middle, the blocks it has a line to on a ring around it, and the rest on a ring outside, each ring
 * large enough that its cards do not touch. The blocks of one system, host, or environment share a wedge of the star.
 */
function star(
  map: Topology,
  ordered: PlacedNode[],
  asked: string | null,
  groupBy: GroupBy,
): Map<string, TopologyPoint> {
  const lines = map.edges.filter((edge) => edge.kind !== "runs-on" && edge.from !== edge.to);
  const degree = (id: string) => lines.filter((edge) => edge.from === id || edge.to === id).length;
  const middle =
    ordered.find((one) => one.node.id === asked) ??
    ordered.reduce((best, one) => (degree(one.node.id) > degree(best.node.id) ? one : best), ordered[0] as PlacedNode);
  const near = new Set(
    lines.flatMap((edge) => (edge.from === middle.node.id ? [edge.to] : edge.to === middle.node.id ? [edge.from] : [])),
  );
  const groupOf = (one: PlacedNode) =>
    (groupBy === "system" ? one.node.system : groupBy === "host" ? one.node.host : one.node.environment) ?? "";
  const others = ordered.filter((one) => one !== middle);
  const inner = others.filter((one) => near.has(one.node.id));
  const outer = others.filter((one) => !near.has(one.node.id));
  // Each group gets one wedge of the star, as wide as its share of the blocks, from the top and clockwise; both rings
  // place its blocks inside it, so a system's frame covers its wedge rather than crossing the star (VEY-169).
  const wedges: { group: string; from: number; size: number }[] = [];

  for (const group of new Set(others.map(groupOf))) {
    const from = wedges.reduce((sum, one) => sum + one.size, -Math.PI / 2);
    wedges.push({
      group,
      from,
      size: (2 * Math.PI * others.filter((one) => groupOf(one) === group).length) / others.length,
    });
  }

  // Where each block of a ring sits round it, and the least angle between two of them.
  const round = (ring: PlacedNode[]) => {
    const angles = new Map<PlacedNode, number>();
    let least = 2 * Math.PI;

    for (const wedge of wedges) {
      const members = ring.filter((one) => groupOf(one) === wedge.group);
      members.forEach((one, index) => angles.set(one, wedge.from + (wedge.size * (index + 0.5)) / members.length));

      if (members.length > 0) {
        least = Math.min(least, wedge.size / members.length);
      }
    }

    return { angles, least };
  };
  const first = round(inner);
  const second = round(outer);
  // A ring is large enough that its cards, each in a cell as wide as the widest card and as tall as the tallest, do not
  // touch: the arc between the two closest holds a cell.
  const cell = Math.max(...ordered.map((one) => cardOf(one.node).width)) + gapAcross;
  const tall = Math.max(...ordered.map((one) => cardOf(one.node).height)) + gapDown;
  const firstRing = Math.max(cell, tall, inner.length > 1 ? cell / first.least : 0);
  const secondRing = Math.max(firstRing + Math.max(cell, tall), outer.length > 1 ? cell / second.least : 0);
  const places = new Map<string, TopologyPoint>();
  const centred = (one: PlacedNode, x: number, y: number) =>
    places.set(one.node.id, { x: x - cardOf(one.node).width / 2, y: y - cardOf(one.node).height / 2 });

  centred(middle, 0, 0);

  for (const [ring, radius] of [
    [first, firstRing],
    [second, secondRing],
  ] as const) {
    for (const [one, angle] of ring.angles) {
      // Wider than tall, as the screen is, so the cards keep their room on the sides.
      centred(one, Math.cos(angle) * radius * 1.4, Math.sin(angle) * radius);
    }
  }

  return places;
}

/** The places moved so they start inside their group, under its heading. */
function normalised(places: Map<string, TopologyPoint>, ordered: PlacedNode[]): Map<string, TopologyPoint> {
  const left = Math.min(...ordered.map((one) => places.get(one.node.id)?.x ?? 0));
  const top = Math.min(...ordered.map((one) => places.get(one.node.id)?.y ?? 0));

  return new Map([...places].map(([id, place]) => [id, { x: place.x - left + groupPad, y: place.y - top + groupHead }]));
}
