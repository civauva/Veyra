import type { Topology, TopologyMapAddition, TopologyMapDocument } from "../api/types";

/** A block's size on a topology map, in map units, as the server's first map draws it. */
const block = { width: 170, height: 90, gap: 24, heading: 40 };

/** Which neighbours of the picked blocks go with them. */
export interface Reach {
  /** What they call. */
  calls: boolean;
  /** What calls them. */
  callers: boolean;
}

/**
 * The blocks and lines that adding a pick brings (ADR 0078): the picked blocks, the neighbours asked for, and every
 * line of the dependency map between two of them.
 *
 * @param map - The dependency map as drawn.
 * @param ids - The picked blocks.
 * @param reach - Which neighbours go with them.
 * @returns The blocks' IDs in the map's order, and the lines between them.
 */
export function pickedWith(map: Topology, ids: string[], reach: Reach): { blocks: string[]; lines: Topology["edges"] } {
  const picked = new Set(ids);
  const all = new Set(ids);

  for (const edge of map.edges) {
    if (reach.calls && picked.has(edge.from)) {
      all.add(edge.to);
    }

    if (reach.callers && picked.has(edge.to)) {
      all.add(edge.from);
    }
  }

  const blocks = map.nodes.filter((node) => all.has(node.id)).map((node) => node.id);
  const lines = map.edges.filter((edge) => edge.from !== edge.to && all.has(edge.from) && all.has(edge.to));

  return { blocks, lines };
}

/**
 * The addition to send: each block placed in a free grid, inside the zone when one is chosen and to the right of the
 * map's blocks otherwise, so nothing already placed moves.
 *
 * @param target - The topology map, as read.
 * @param map - The dependency map, for the blocks' names.
 * @param picked - What {@link pickedWith} chose.
 * @param zone - The zone they go in, or null.
 * @returns The addition, from the version read.
 */
export function additionFor(
  target: TopologyMapDocument,
  map: Topology,
  picked: { blocks: string[]; lines: Topology["edges"] },
  zone: string | null,
): TopologyMapAddition {
  const names = new Map(map.nodes.map((node) => [node.id, node.name]));
  const linked = new Set(target.blocks.flatMap((one) => (one.link ? [one.link] : [])));
  const fresh = picked.blocks.filter((id) => !linked.has(id));
  const box = target.zones.find((one) => one.id === zone) ?? null;
  const columns = box ? Math.max(1, Math.floor((box.width - block.gap) / (block.width + block.gap))) : 3;
  const inside = box ? target.blocks.filter((one) => one.zone === box.id) : target.blocks;
  // Below what the zone holds already, or right of everything on the map.
  const left = box
    ? box.x + block.gap
    : Math.max(0, ...target.blocks.map((one) => one.x + block.width + block.gap * 2));
  const top = box
    ? Math.max(box.y + block.heading, ...inside.map((one) => one.y + block.height + block.gap))
    : Math.min(0, ...target.blocks.map((one) => one.y));

  return {
    version: target.version,
    zone,
    blocks: fresh.map((id, index) => ({
      link: id,
      name: names.get(id) ?? id,
      x: left + (index % columns) * (block.width + block.gap),
      y: top + Math.floor(index / columns) * (block.height + block.gap),
    })),
    lines: picked.lines.map((edge) => ({ from: edge.from, to: edge.to, kind: edge.kind })),
  };
}
