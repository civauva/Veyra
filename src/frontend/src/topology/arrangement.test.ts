import { describe, expect, it } from "vitest";

import type { Topology } from "../api/types";
import { arrange, forgetArrangement, groupHead, groupPad, leastBoxOf, rearrange } from "./arrangement";
import { applyCatalog } from "./topologyCatalog";
import { shopCatalog, shopNodes, shopSeen, shopTopology } from "./testTopology";

/** The value, which the test expects to be there. */
function found<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error("Expected a value.");
  }

  return value;
}

/** The shop with the catalog's places of an edit. */
function withPlaces(edited: typeof shopCatalog): Topology {
  return applyCatalog(shopSeen, edited);
}

describe("arrange", () => {
  it("gives every group of the grouping one box holding all its blocks", () => {
    const arrangement = arrange(shopTopology, "system");

    expect(arrangement.groups.map((group) => [group.id, group.kind])).toEqual([
      ["sys-1", "system"],
      ["sys-2", "system"],
      ["none", "none"],
    ]);

    for (const group of arrangement.groups) {
      for (const id of group.members) {
        const block = arrangement.blocks.get(id);
        expect(block?.group).toBe(group.id);
        expect(found(block).x).toBeGreaterThanOrEqual(group.x + groupPad);
        expect(found(block).y).toBeGreaterThanOrEqual(group.y + groupHead);
        expect(found(block).x + found(block).width).toBeLessThanOrEqual(group.x + group.width);
        expect(found(block).y + found(block).height).toBeLessThanOrEqual(group.y + group.height);
      }
    }
  });

  it("stands the entry before the services and the data after them inside a group", () => {
    const blocks = arrange(shopTopology, "system").blocks;
    const x = (name: keyof typeof shopNodes) => found(blocks.get(shopNodes[name].id)).x;

    expect(x("shopWeb")).toBeLessThan(x("storefront"));
    expect(x("storefront")).toBeLessThan(x("catalog"));
    expect(x("catalog")).toBeLessThan(x("catalogDb"));
  });

  it("groups by host with the blocks outside a host in none, and the host's block in its own group", () => {
    const arrangement = arrange(shopTopology, "host");

    expect(arrangement.blocks.get(shopNodes.orders.id)?.group).toBe("host:app-01");
    expect(arrangement.blocks.get(shopNodes.app01.id)?.group).toBe("host:app-01");
    expect(arrangement.blocks.get(shopNodes.stripe.id)?.group).toBe("outside");
    expect(arrangement.groups.some((group) => group.id === "none")).toBe(true);
  });

  it("leaves a framed host out of the blocks when the map draws hosts as frames", () => {
    const arrangement = arrange(shopTopology, "host", { hostsAsFrames: true });

    expect(arrangement.blocks.has(shopNodes.app01.id)).toBe(false);
    expect(arrangement.blocks.has(shopNodes.orders.id)).toBe(true);
  });

  it("puts groups nobody placed in rows that never overlap", () => {
    const groups = arrange(shopTopology, "host").groups;

    for (const one of groups) {
      for (const other of groups.filter((group) => group !== one)) {
        const apart =
          one.x + one.width <= other.x ||
          other.x + other.width <= one.x ||
          one.y + one.height <= other.y ||
          other.y + other.height <= one.y;
        expect(apart).toBe(true);
      }
    }
  });
});

describe("rearrange", () => {
  it("moves a group with its blocks in both pictures, and keeps every other group where it stood", () => {
    const before = arrange(shopTopology, "system");
    const shop = found(before.groups.find((group) => group.id === "sys-1"));
    const billing = found(before.groups.find((group) => group.id === "sys-2"));
    const edited = rearrange(shopCatalog, before, {
      groups: new Map([["sys-1", { ...shop, x: shop.x + 300, y: shop.y + 900 }]]),
    });
    const after = arrange(withPlaces(edited), "system");
    const moved = found(after.groups.find((group) => group.id === "sys-1"));

    expect([moved.x, moved.y]).toEqual([Math.round(shop.x + 300), Math.round(shop.y + 900)]);
    expect(after.groups.find((group) => group.id === "sys-2")).toMatchObject({ x: billing.x, y: billing.y });
    const was = found(before.blocks.get(shopNodes.orders.id));
    expect(after.blocks.get(shopNodes.orders.id)).toMatchObject({ x: was.x + 300, y: was.y + 900 });
  });

  it("keeps a moved block's place in its group, never above the heading, and grows the group to hold it", () => {
    const before = arrange(shopTopology, "system");
    const shop = found(before.groups.find((group) => group.id === "sys-1"));
    const edited = rearrange(shopCatalog, before, {
      blocks: new Map([[shopNodes.orders.id, { x: shop.x + shop.width + 200, y: shop.y + 10 }]]),
    });
    const after = arrange(withPlaces(edited), "system");
    const orders = found(after.blocks.get(shopNodes.orders.id));
    const grown = found(after.groups.find((group) => group.id === "sys-1"));

    expect(orders.y).toBe(shop.y + groupHead);
    expect(grown.x + grown.width).toBeGreaterThanOrEqual(orders.x + orders.width + groupPad);
    expect(orders.placed).toBe(true);
  });

  it("resizes a group, but never smaller than its blocks", () => {
    const before = arrange(shopTopology, "system");
    const shop = found(before.groups.find((group) => group.id === "sys-1"));
    const bigger = rearrange(shopCatalog, before, {
      groups: new Map([["sys-1", { ...shop, width: shop.width + 400, height: shop.height + 100 }]]),
    });
    const tiny = rearrange(shopCatalog, before, { groups: new Map([["sys-1", { ...shop, width: 10, height: 10 }]]) });

    expect(arrange(withPlaces(bigger), "system").groups[0]).toMatchObject({
      width: Math.round(shop.width + 400),
      height: Math.round(shop.height + 100),
    });
    expect(arrange(withPlaces(tiny), "system").groups[0]).toMatchObject(leastBoxOf(before, "sys-1"));
  });

  it("names an environment's group with its label, in that grouping only", () => {
    const before = arrange(shopTopology, "environment");
    const edited = rearrange(shopCatalog, before, { labels: new Map([["environment:production", "Live"]]) });

    expect(arrange(withPlaces(edited), "environment").groups[0]?.name).toBe("Live");
    expect(edited.groupPlaces?.every((place) => place.grouping === "environment")).toBe(true);
  });

  it("puts a block back in its column, and a new block in a free place of its group", () => {
    const before = arrange(shopTopology, "system");
    const placed = rearrange(shopCatalog, before, {});
    const back = rearrange(placed, arrange(withPlaces(placed), "system"), {
      blocks: new Map([
        [shopNodes.orders.id, null],
        [shopNodes.catalog.id, null],
      ]),
    });
    const after = arrange(withPlaces(back), "system");

    expect(after.blocks.get(shopNodes.orders.id)?.placed).toBe(false);
    // Its own column, not the first one free, even with every other block of its group placed.
    expect(after.blocks.get(shopNodes.catalog.id)?.x).toBe(before.blocks.get(shopNodes.catalog.id)?.x);
    expect(after.blocks.get(shopNodes.orders.id)?.x).toBe(before.blocks.get(shopNodes.orders.id)?.x);
    for (const one of after.blocks.values()) {
      for (const other of [...after.blocks.values()].filter((block) => block !== one)) {
        const apart =
          one.x + one.width <= other.x ||
          other.x + other.width <= one.x ||
          one.y + one.height <= other.y ||
          other.y + other.height <= one.y;
        expect(apart).toBe(true);
      }
    }
  });

  it("forgets one grouping and keeps the others", () => {
    const bySystem = rearrange(shopCatalog, arrange(shopTopology, "system"), {});
    const both = rearrange(bySystem, arrange(withPlaces(bySystem), "host"), {});
    const forgotten = forgetArrangement(both, "system");

    expect(forgotten.groupPlaces?.every((place) => place.grouping === "host")).toBe(true);
    expect(forgotten.blockPlaces?.length).toBeGreaterThan(0);
  });
});

describe("arrange by the map's layout (ADR 0074)", () => {
  const fresh = { ...shopNodes.orders, id: "service:production:inventory-api", name: "inventory-api" };
  const quiet = {
    ...shopNodes.orders,
    id: "service:production:legacy",
    name: "legacy",
    state: "quiet" as const,
    quiet: true,
  };

  /** The shop with every block placed by system, as choosing a fixed layout leaves it, and the given layout. */
  function placed(layout: "open" | "fixed" | "fixed-new", ...more: Topology["nodes"]): Topology {
    const catalog = rearrange(shopCatalog, arrange(shopTopology, "system"), {});

    return {
      ...shopTopology,
      nodes: [...shopTopology.nodes, ...more],
      groupPlaces: catalog.groupPlaces,
      blockPlaces: catalog.blockPlaces,
      layout,
    };
  }

  it("leaves a block nobody placed off a fixed map, and counts it", () => {
    const arrangement = arrange(placed("fixed", fresh), "system");

    expect(arrangement.blocks.has(fresh.id)).toBe(false);
    expect(arrangement.leftOut.map((node) => node.id)).toEqual([fresh.id]);
    expect(arrangement.fresh.size).toBe(0);
  });

  it("draws a block left off a fixed map when an Admin adds it", () => {
    const arrangement = arrange(placed("fixed", fresh), "system", { include: new Set([fresh.id]) });

    expect(arrangement.blocks.has(fresh.id)).toBe(true);
    expect(arrangement.leftOut).toEqual([]);
  });

  it("draws every block of a fixed map nobody arranged yet", () => {
    const arrangement = arrange({ ...shopTopology, nodes: [...shopTopology.nodes, fresh], layout: "fixed" }, "system");

    expect(arrangement.blocks.has(fresh.id)).toBe(true);
    expect(arrangement.leftOut).toEqual([]);
  });

  it("gives a new block a free place on a fixed map that allows new ones, marked new, and moves nothing else", () => {
    const before = arrange(placed("fixed"), "system");
    const arrangement = arrange(placed("fixed-new", fresh), "system");

    expect(arrangement.blocks.has(fresh.id)).toBe(true);
    expect([...arrangement.fresh]).toEqual([fresh.id]);

    for (const [id, block] of before.blocks) {
      expect(arrangement.blocks.get(id)).toMatchObject({ x: block.x, y: block.y });
    }
  });

  it("marks a block first seen in the last day as new on an open map, and never a quiet one", () => {
    const to = shopTopology.to;
    const hourAgo = new Date(Date.parse(to) - 3_600_000).toISOString();
    const weekAgo = new Date(Date.parse(to) - 7 * 86_400_000).toISOString();
    const map: Topology = {
      ...shopTopology,
      nodes: [
        ...shopTopology.nodes.map((node) => ({ ...node, firstSeen: weekAgo })),
        { ...fresh, firstSeen: hourAgo },
        { ...quiet, firstSeen: hourAgo },
      ],
    };

    expect([...arrange(map, "system").fresh]).toEqual([fresh.id]);
  });

  it("keeps a quiet block with a place on a fixed map, and leaves off, uncounted, one without", () => {
    const withPlace = { ...quiet, id: shopNodes.catalog.id, name: shopNodes.catalog.name };
    const map = placed("fixed", quiet);
    const arrangement = arrange(
      { ...map, nodes: [...map.nodes.filter((node) => node.id !== withPlace.id), withPlace] },
      "system",
    );

    expect(arrangement.blocks.has(withPlace.id)).toBe(true);
    expect(arrangement.blocks.has(quiet.id)).toBe(false);
    expect(arrangement.leftOut).toEqual([]);
  });
});

describe("what counts as new after an upgrade (ADR 0074)", () => {
  it("marks nothing new that was first seen in the day after the map began remembering blocks", () => {
    const to = shopTopology.to;
    const hourAgo = new Date(Date.parse(to) - 3_600_000).toISOString();
    const map: Topology = {
      ...shopTopology,
      seenSince: new Date(Date.parse(to) - 2 * 3_600_000).toISOString(),
      nodes: shopTopology.nodes.map((node) => ({ ...node, firstSeen: hourAgo })),
    };

    expect(arrange(map, "system").fresh.size).toBe(0);
  });
});
