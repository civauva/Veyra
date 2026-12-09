import { describe, expect, it } from "vitest";

import type { TopologyCatalog } from "../api/types";
import { arrange, rearrange } from "./arrangement";
import { applyCatalog } from "./topologyCatalog";
import { shopCatalog, shopNodes, shopSeen, shopTopology } from "./testTopology";
import { arrangeCatalog } from "./topologyArrange";
import { edgeLabel, textWidth } from "./topologyFormat";
import { layoutMap } from "./topologyLayout";

/** The value, which the test expects to be there. */
function found<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error("Expected a value.");
  }

  return value;
}

/** The map drawn with the places an arrangement wrote into the catalog. */
function drawn(catalog: TopologyCatalog) {
  return layoutMap(applyCatalog(shopSeen, catalog), "system");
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
  it("arrangeCatalog_Automatic_ForgetsEveryPlaceOfTheGrouping", () => {
    const placed = rearrange(shopCatalog, arrange(shopTopology, "system"), {});
    const byHost = rearrange(placed, arrange(applyCatalog(shopSeen, placed), "host"), {});

    const automatic = arrangeCatalog(byHost, applyCatalog(shopSeen, byHost), "system", "automatic", null);

    expect(automatic.groupPlaces?.some((one) => one.grouping === "system")).toBe(false);
    expect(automatic.blockPlaces?.some((one) => one.grouping === "system")).toBe(false);
    expect(automatic.groupPlaces?.some((one) => one.grouping === "host")).toBe(true);
  });

  it.each(["waterfall", "star", "grid"] as const)(
    "arrangeCatalog_%s_PlacesEveryBlockInItsGroupWithoutOverlaps",
    (style) => {
      const catalog = arrangeCatalog(shopCatalog, shopTopology, "system", style, null);
      const layout = drawn(catalog);
      const groupOf = arrange(shopTopology, "system").blocks;

      // Every block is placed in its own group, and no card covers another (VEY-169, VEY-224).
      expect(catalog.blockPlaces?.length).toBe(shopTopology.nodes.length);
      expect(catalog.blockPlaces?.every((place) => place.group === groupOf.get(place.id)?.group)).toBe(true);
      expect(catalog.groupPlaces ?? []).toEqual([]);
      expect(overlapping(layout)).toEqual([]);
    },
  );

  it("arrangeCatalog_Waterfall_PutsCallersAboveWhatTheyCall", () => {
    const layout = drawn(arrangeCatalog(shopCatalog, shopTopology, "system", "waterfall", null));
    const y = (id: string) => layout.nodes.find((one) => one.node.id === id)?.y ?? 0;

    expect(y(shopNodes.shopWeb.id)).toBeLessThan(y(shopNodes.storefront.id));
    expect(y(shopNodes.storefront.id)).toBeLessThan(y(shopNodes.catalog.id));
    expect(y(shopNodes.catalog.id)).toBeLessThan(y(shopNodes.catalogDb.id));
  });

  it("arrangeCatalog_Star_PutsTheChosenBlockInTheMiddleOfItsGroupAndItsNeighboursNearest", () => {
    const layout = drawn(arrangeCatalog(shopCatalog, shopTopology, "system", "star", shopNodes.orders.id));
    const middle = (id: string) => {
      const placed = layout.nodes.find((one) => one.node.id === id);

      return { x: (placed?.x ?? 0) + (placed?.width ?? 0) / 2, y: (placed?.y ?? 0) + (placed?.height ?? 0) / 2 };
    };
    const centre = middle(shopNodes.orders.id);
    const distance = (id: string) => Math.hypot(middle(id).x - centre.x, middle(id).y - centre.y);
    const shop = layout.nodes.filter((one) => one.node.system === "sys-1");
    const xs = shop.map((one) => one.x + one.width / 2);
    const ys = shop.map((one) => one.y + one.height / 2);

    const box = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    const fromBox = (id: string) => Math.hypot(middle(id).x - box.x, middle(id).y - box.y);

    // orders-api stands nearest the middle of its system, what it calls nearer than what it does not touch.
    expect(shop.every((one) => fromBox(shopNodes.orders.id) <= fromBox(one.node.id))).toBe(true);
    expect(distance(shopNodes.ordersDb.id)).toBeLessThan(distance(shopNodes.catalogDb.id));
  });

  it.each(["waterfall", "star", "grid"] as const)("arrangeCatalog_%s_KeepsEveryEdgeLabelOffTheCards", (style) => {
    const layout = drawn(arrangeCatalog(shopCatalog, shopTopology, "system", style, null));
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

  it("arrangeCatalog_AnyStyle_KeepsEachGroupsFrameAroundItsBlocks", () => {
    const layout = drawn(arrangeCatalog(shopCatalog, shopTopology, "system", "star", null));

    for (const frame of layout.frames) {
      for (const id of frame.members) {
        const card = layout.nodes.find((one) => one.node.id === id);
        expect(card).toBeDefined();
        expect(found(card).x).toBeGreaterThanOrEqual(frame.x);
        expect(found(card).y).toBeGreaterThanOrEqual(frame.y);
        expect(found(card).x + found(card).width).toBeLessThanOrEqual(frame.x + frame.width);
        expect(found(card).y + found(card).height).toBeLessThanOrEqual(frame.y + frame.height);
      }
    }
  });
});
