import { describe, expect, it } from "vitest";

import { shopNodes, shopTopology } from "./testTopology";
import { arrange } from "./topologyArrange";
import { edgeLabel, textWidth } from "./topologyFormat";
import { layoutMap } from "./topologyLayout";

/** The map drawn with the places an arrangement pinned. */
function drawn(places: ReturnType<typeof arrange>) {
  return layoutMap(
    { ...shopTopology, nodes: shopTopology.nodes.map((node) => ({ ...node, pinned: places.get(node.id) ?? null })) },
    "system",
  );
}

/** The pairs of cards drawn over each other. */
function overlapping(layout: ReturnType<typeof layoutMap>): string[] {
  return layout.nodes.flatMap((one, index) =>
    layout.nodes
      .slice(index + 1)
      .filter(
        (other) =>
          one.x < other.x + other.width &&
          other.x < one.x + one.width &&
          one.y < other.y + other.height &&
          other.y < one.y + one.height,
      )
      .map((other) => `${one.node.name} & ${other.node.name}`),
  );
}

describe("topologyArrange", () => {
  it("arrange_Automatic_UnpinsEveryBlock", () => {
    const places = arrange(shopTopology, "system", "automatic", null);

    expect([...places.keys()].sort()).toEqual(shopTopology.nodes.map((node) => node.id).sort());
    expect([...places.values()].every((place) => place === null)).toBe(true);
  });

  it.each(["waterfall", "star", "grid"] as const)("arrange_%s_PinsEveryBlockWithoutOverlaps", (style) => {
    const places = arrange(shopTopology, "system", style, null);
    const layout = drawn(places);

    // Every block gets a place on the map, below the headings, and no card covers another (VEY-169).
    expect(places.size).toBe(shopTopology.nodes.length);
    expect([...places.values()].every((place) => place !== null && place.x >= 0 && place.y >= 60)).toBe(true);
    expect(overlapping(layout)).toEqual([]);
  });

  it("arrange_Waterfall_PutsCallersAboveWhatTheyCall", () => {
    const places = arrange(shopTopology, "system", "waterfall", null);
    const y = (id: string) => places.get(id)?.y ?? 0;

    expect(y(shopNodes.shopWeb.id)).toBeLessThan(y(shopNodes.storefront.id));
    expect(y(shopNodes.storefront.id)).toBeLessThan(y(shopNodes.catalog.id));
    expect(y(shopNodes.catalog.id)).toBeLessThan(y(shopNodes.catalogDb.id));
  });

  it("arrange_Star_PutsTheChosenBlockInTheMiddleAndItsNeighboursNearest", () => {
    const places = arrange(shopTopology, "system", "star", shopNodes.orders.id);
    const layout = drawn(places);
    const middle = (id: string) => {
      const placed = layout.nodes.find((one) => one.node.id === id);

      return { x: (placed?.x ?? 0) + (placed?.width ?? 0) / 2, y: (placed?.y ?? 0) + (placed?.height ?? 0) / 2 };
    };
    const centre = middle(shopNodes.orders.id);
    const distance = (id: string) => Math.hypot(middle(id).x - centre.x, middle(id).y - centre.y);
    const xs = layout.nodes.map((one) => one.x + one.width / 2);
    const ys = layout.nodes.map((one) => one.y + one.height / 2);

    // orders-api sits in the middle of the arrangement, what it calls nearer than what it does not touch.
    expect(Math.abs(centre.x - (Math.min(...xs) + Math.max(...xs)) / 2)).toBeLessThan(40);
    expect(Math.abs(centre.y - (Math.min(...ys) + Math.max(...ys)) / 2)).toBeLessThan(40);
    expect(distance(shopNodes.ordersDb.id)).toBeLessThan(distance(shopNodes.catalogDb.id));
  });

  it.each(["waterfall", "star", "grid"] as const)("arrange_%s_KeepsEveryEdgeLabelOffTheCards", (style) => {
    const layout = drawn(arrange(shopTopology, "system", style, null));
    const hidden = layout.edges
      .filter((placed) => edgeLabel(placed.edge))
      .flatMap((placed) => {
        const half = (textWidth(edgeLabel(placed.edge) ?? "", 11) + 16) / 2;

        return layout.nodes
          .filter(
            (one) =>
              placed.label.x - half < one.x + one.width &&
              one.x < placed.label.x + half &&
              placed.label.y - 11 < one.y + one.height &&
              one.y < placed.label.y + 11,
          )
          .map((one) => `${edgeLabel(placed.edge)} on ${one.node.name}`);
      });

    // A line can pass behind a card on an arranged map; its label moves along the line rather than hide (VEY-169).
    expect(hidden).toEqual([]);
  });

  it("arrange_Star_GivesEachSystemOneWedge", () => {
    const layout = drawn(arrange(shopTopology, "system", "star", shopNodes.orders.id));
    const centreOf = (one: (typeof layout.nodes)[number]) => ({
      x: one.x + one.width / 2,
      y: one.y + one.height / 2,
    });
    const placedMiddle = layout.nodes.find((one) => one.node.id === shopNodes.orders.id);
    expect(placedMiddle).toBeDefined();
    const middle = centreOf(placedMiddle as (typeof layout.nodes)[number]);
    const systems = layout.nodes
      .filter((one) => one.node.id !== shopNodes.orders.id)
      .map((one) => ({
        angle: Math.atan2(centreOf(one).y - middle.y, (centreOf(one).x - middle.x) / 1.4),
        system: one.node.system ?? "",
      }))
      .sort((a, b) => a.angle - b.angle)
      .map((one) => one.system);
    const runs = systems.filter((system, index) => system !== systems[(index + systems.length - 1) % systems.length]);

    // Going round the star, inner and outer ring alike, a system's blocks come one after another: its frame covers
    // one wedge rather than crossing the star (VEY-169).
    expect(runs.length).toBe(new Set(systems).size);
  });
});
