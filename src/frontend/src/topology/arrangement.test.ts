import { describe, expect, it } from "vitest";

import type { Topology } from "../api/types";
import { arrange, groupHead, groupPad } from "./arrangement";
import { shopNodes, shopTopology } from "./testTopology";

/** The value, which the test expects to be there. */
function found<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error("Expected a value.");
  }

  return value;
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
    const arrangement = arrange(shopTopology, "system");
    const boxes = new Map(arrangement.groups.map((group) => [group.id, group]));

    return {
      ...shopTopology,
      nodes: [...shopTopology.nodes, ...more],
      groupPlaces: arrangement.groups.map((group) => ({
        grouping: "system" as const,
        id: group.id,
        x: group.x,
        y: group.y,
        width: group.width,
        height: group.height,
        label: null,
      })),
      // A block's place is kept from its group's corner.
      blockPlaces: [...arrangement.blocks.values()].map((block) => ({
        grouping: "system" as const,
        id: block.id,
        group: block.group,
        x: block.x - (boxes.get(block.group)?.x ?? 0),
        y: block.y - (boxes.get(block.group)?.y ?? 0),
      })),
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
